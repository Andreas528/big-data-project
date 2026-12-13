#!/usr/bin/env python3
"""Spark Streaming client: live weather -> trained model -> crime predictions.

1. Picks up every new message on the Kafka topic `live-weather`.
2. Predicts crimes per precinct, hour and offense level with the trained model.
3. Publishes one message per weather message to the Kafka topic `processed`,
   in the Avro schema src/schemas/avro/crime_prediction.json.

Runs on the cluster with ../weather-stream.yaml.

Environment variables:
  KAFKA_BOOTSTRAP_SERVERS       default: kafka:9092
  KAFKA_TOPIC                   default: live-weather
  OUTPUT_TOPIC                  default: processed
  KAFKA_SCHEMA_REGISTRY_URL     default: http://kafka-schema-registry:8081
  KAFKA_STARTING_OFFSETS        default: latest (first run only, then the checkpoint decides)
  CHECKPOINT_PATH               default: hdfs://namenode:9000/data/checkpoints/weather-stream
  PREDICTION_SCHEMA_PATH        default: crime_prediction.json in src/schemas/avro
  WEATHER_AVRO_SCHEMA_FILE      optional local .avsc fallback
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request
from collections import defaultdict
from datetime import date, datetime, timezone
from pathlib import Path

from confluent_kafka import Producer
from confluent_kafka.schema_registry import SchemaRegistryClient
from confluent_kafka.schema_registry.avro import AvroSerializer
from confluent_kafka.serialization import MessageField, SerializationContext
from pyspark.ml import PipelineModel
from pyspark.sql import DataFrame, SparkSession
from pyspark.sql import functions as F
from pyspark.sql.avro.functions import from_avro

# spark-submit only puts this file's own folder on the path; data/ is one level up
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from data.calculate_historical_data import add_calendar_features  # noqa: E402
from data.prepare_weather_data import normalize_borough, prepare_weather_data  # noqa: E402

KAFKA_BOOTSTRAP_SERVERS = os.getenv("KAFKA_BOOTSTRAP_SERVERS", "kafka:9092")
KAFKA_TOPIC = os.getenv("KAFKA_TOPIC", "live-weather")
SCHEMA_REGISTRY_URL = os.getenv(
    "KAFKA_SCHEMA_REGISTRY_URL", "http://kafka-schema-registry:8081"
)
STARTING_OFFSETS = os.getenv("KAFKA_STARTING_OFFSETS", "latest")
LOCAL_SCHEMA_FILE = os.getenv("WEATHER_AVRO_SCHEMA_FILE", "")
OUTPUT_TOPIC = os.getenv("OUTPUT_TOPIC", "processed")
CHECKPOINT_PATH = os.getenv(
    "CHECKPOINT_PATH", "hdfs://namenode:9000/data/checkpoints/weather-stream"
)
PREDICTION_SCHEMA_PATH = os.getenv(
    "PREDICTION_SCHEMA_PATH",
    str(Path(__file__).resolve().parent / "../../../schemas/avro/crime_prediction.json"),
)

MODEL_PATH = "hdfs:///models/crime_model"
PRECINCTS_PATH = "hdfs:///data/processed/precincts/"
BASELINE_PATH = "hdfs:///data/processed/hourly_baseline/"

# The weather fields in crime_prediction.json
WEATHER_FIELDS = [
    "latitude", "longitude", "timezone", "temperature", "humidity", "precipitation",
    "wind_gusts", "rain", "snowfall", "wind_speed", "visibility",
]


def load_avro_schema() -> str:
    """Fetch the latest `<topic>-value` schema, or use a local .avsc fallback."""
    subject = f"{KAFKA_TOPIC}-value"
    url = f"{SCHEMA_REGISTRY_URL.rstrip('/')}/subjects/{subject}/versions/latest"

    try:
        with urllib.request.urlopen(url, timeout=30) as response:
            payload = json.loads(response.read().decode("utf-8"))
        schema_json = payload.get("schema")
        if not schema_json:
            raise RuntimeError("Response did not contain a 'schema' field.")
        return schema_json
    except (urllib.error.HTTPError, urllib.error.URLError, RuntimeError) as exc:
        print(f"[weather] Schema Registry lookup failed: {exc}")
        if not LOCAL_SCHEMA_FILE:
            raise RuntimeError(
                "Set WEATHER_AVRO_SCHEMA_FILE or register the 'live-weather-value' "
                "subject in Schema Registry."
            ) from exc

    schema_path = Path(LOCAL_SCHEMA_FILE).expanduser().resolve()
    return schema_path.read_text(encoding="utf-8")


def read_weather_stream(spark: SparkSession) -> DataFrame:
    """Return a Structured Streaming DataFrame of decoded weather Avro records
    (one row per weather record; each Kafka message carries an array of them).
    """
    schema_json = load_avro_schema()

    raw = (
        spark.readStream.format("kafka")
        .option("kafka.bootstrap.servers", KAFKA_BOOTSTRAP_SERVERS)
        .option("subscribe", KAFKA_TOPIC)
        .option("startingOffsets", STARTING_OFFSETS)
        .option("failOnDataLoss", "false")
        # One message (a complete forecast) at a time, so each gets its own prediction
        .option("maxOffsetsPerTrigger", "1")
        .load()
        .filter(F.col("value").isNotNull())
    )

    # Confluent wire format: [magic byte][4-byte schema id][Avro payload].
    # `substring` is binary-safe in Spark 3.x.
    avro_bytes = F.expr("substring(value, 6, length(value) - 5)")

    # Each message holds an array of weather records, so explode it into one
    # row per record.
    return (
        raw.select(F.explode(from_avro(avro_bytes, schema_json)).alias("record"))
        .select("record.*")
    )


def predict(spark: SparkSession, weather: DataFrame) -> DataFrame:
    """One row per precinct, forecast hour and offense level, with `predicted` and `usual`."""
    # Loaded for every message, so a newly trained model is used without a restart
    model = PipelineModel.load(MODEL_PATH)
    offense_levels = model.stages[0].labelsArray[0]
    precincts = spark.read.format("avro").load(PRECINCTS_PATH).dropDuplicates(["precinct"])

    # The same columns as in training
    grid = (
        precincts
        .join(prepare_weather_data(weather), "borough")
        .withColumn("offense_level", F.explode(F.array(*[F.lit(o) for o in offense_levels])))
        .withColumn("hour_of_day", F.hour("hour"))
        .withColumn("day_of_week", F.dayofweek("hour"))
        .withColumn("month", F.month("hour"))
    )
    predictions = model.transform(grid).withColumn("date", F.to_date("hour"))

    # The usual number of crimes in the same hour of the day
    baseline = spark.read.format("avro").load(BASELINE_PATH).select(
        "precinct", "offense_level", "weekday", "season", "hour_of_day",
        F.col("historical_average").alias("usual"),
    )
    return (
        add_calendar_features(predictions, "date")
        .join(baseline, ["precinct", "offense_level", "weekday", "season", "hour_of_day"], "left")
        .select(
            F.col("hour").cast("long").alias("epoch"), "borough", "precinct", "offense_level",
            F.col("predicted_crimes").alias("predicted"),
            F.coalesce("usual", F.lit(0.0)).alias("usual"),
        )
    )


def build_prediction(weather_rows, prediction_rows) -> dict:
    """Collected rows -> one record in the crime_prediction schema."""
    levels = defaultdict(lambda: defaultdict(list))  # (epoch, borough) -> precinct -> offense levels
    for r in prediction_rows:
        levels[r["epoch"], r["borough"]][int(r["precinct"])].append({
            "offense_level": r["offense_level"],
            "usual": r["usual"],
            "predicted": r["predicted"],
        })

    days = defaultdict(lambda: defaultdict(list))  # date -> epoch -> boroughs
    for r in weather_rows:
        precincts = levels.get((r["epoch"], r["borough"]))
        if not precincts:
            continue
        days[r["local_date"]][r["epoch"]].append({
            "borough": r["borough"].replace(" ", "_"),
            "weather": {field: r[field] for field in WEATHER_FIELDS},
            "precincts": [
                {
                    "precinct": precinct,
                    "offense_levels": sorted(precincts[precinct], key=lambda o: o["offense_level"]),
                }
                for precinct in sorted(precincts)
            ],
        })

    return {
        "generated_at": datetime.now(timezone.utc),
        "days": [
            {
                "date": date.fromisoformat(day),  # New York date
                "hours": [
                    {
                        "timestamp": datetime.fromtimestamp(epoch, timezone.utc),
                        "boroughs": sorted(days[day][epoch], key=lambda b: b["borough"]),
                    }
                    for epoch in sorted(days[day])
                ],
            }
            for day in sorted(days)
        ],
    }


def send_to_kafka(prediction: dict) -> None:
    """Publish one crime_prediction message on the output topic."""
    serializer = AvroSerializer(
        SchemaRegistryClient({"url": SCHEMA_REGISTRY_URL}),
        Path(PREDICTION_SCHEMA_PATH).read_text(encoding="utf-8"),
    )
    value = serializer(prediction, SerializationContext(OUTPUT_TOPIC, MessageField.VALUE))

    errors = []
    producer = Producer({"bootstrap.servers": KAFKA_BOOTSTRAP_SERVERS})
    # The webserver ignores messages without a key
    producer.produce(
        OUTPUT_TOPIC, key="forecast", value=value,
        # The HDFS sink picks the date folder from the message timestamp
        timestamp=int(prediction["generated_at"].timestamp() * 1000),
        on_delivery=lambda err, _: errors.append(err) if err else None,
    )
    if producer.flush(30) > 0 or errors:
        raise RuntimeError(f"Could not send prediction to '{OUTPUT_TOPIC}': {errors or 'timeout'}")


def process_batch(batch: DataFrame, batch_id: int) -> None:
    """New weather -> prediction -> Kafka. An error stops the stream, and the message is retried."""
    # The output schema has no nulls, so leave out hours with missing weather
    weather = batch.dropna().cache()
    try:
        weather_rows = (
            weather
            .withColumn("hour", F.date_trunc("hour", F.to_timestamp("timestamp")))
            .select(
                F.col("hour").cast("long").alias("epoch"),
                F.date_format("hour", "yyyy-MM-dd").alias("local_date"),
                normalize_borough(F.col("borough")).alias("borough"),
                *WEATHER_FIELDS,
            )
            .dropDuplicates(["epoch", "borough"])
            .collect()
        )
        prediction = build_prediction(
            weather_rows, predict(batch.sparkSession, weather).collect()
        )
        if not prediction["days"]:
            print(f"[batch {batch_id}] no predictions from this weather message, nothing sent")
            return
        send_to_kafka(prediction)
        print(f"[batch {batch_id}] sent predictions for "
              f"{[str(d['date']) for d in prediction['days']]} to '{OUTPUT_TOPIC}'")
    finally:
        weather.unpersist()


def main() -> None:
    spark = (
        SparkSession.builder
        .appName("WeatherKafkaAvroStream")
        .config("spark.sql.session.timeZone", "America/New_York")  # same as in training
        .getOrCreate()
    )
    spark.sparkContext.setLogLevel("WARN")

    (
        read_weather_stream(spark)
        .writeStream
        .foreachBatch(process_batch)
        .option("checkpointLocation", CHECKPOINT_PATH)
        .start()
        .awaitTermination()
    )


if __name__ == "__main__":
    main()
