"""Prediction job: live weather forecast from Kafka -> crime predictions for the next 3 days.

1. Reads the newest forecast from the Kafka topic `live-weather` (published every 15 minutes).
2. Predicts crimes per precinct, hour and offense level with the trained model.
3. Sums them per day and adds the usual level from the historical baseline.
4. Writes the result to:
   - Kafka topic `processed`, id "forecast" (the webserver's /api/forecast)
   - HDFS as Avro, /data/predictions and /data/weather_forecast (Hive and the report)
"""
import json
import os
from collections import defaultdict
from datetime import datetime, timedelta, timezone

from confluent_kafka import Producer
from confluent_kafka.schema_registry import SchemaRegistryClient
from confluent_kafka.schema_registry.avro import AvroSerializer
from confluent_kafka.serialization import MessageField, SerializationContext
from pyspark.ml import PipelineModel
from pyspark.sql import SparkSession, Window
from pyspark.sql import functions as F
from pyspark.sql.avro.functions import from_avro

from data.calculate_historical_data import add_calendar_features
from data.prepare_weather_data import prepare_weather_data
from models.predict_crime import predict_crimes
from streaming.weather_kafka_avro_stream import load_avro_schema

KAFKA = os.getenv("KAFKA_BOOTSTRAP_SERVERS", "kafka:9092")
SCHEMA_REGISTRY_URL = os.getenv("KAFKA_SCHEMA_REGISTRY_URL", "http://kafka-schema-registry:8081")
WEATHER_TOPIC = os.getenv("KAFKA_TOPIC", "live-weather")
OUTPUT_TOPIC = os.getenv("OUTPUT_TOPIC", "processed")

MODEL_PATH = "hdfs:///models/crime_model"
PRECINCTS_PATH = "hdfs:///data/processed/precincts/"
BASELINE_PATH = "hdfs:///data/processed/historical_baseline/"
PREDICTIONS_PATH = "hdfs:///data/predictions/"
WEATHER_FORECAST_PATH = "hdfs:///data/weather_forecast/"

DAYS = 3
BOROUGHS = ["MANHATTAN", "BRONX", "BROOKLYN", "QUEENS", "STATEN ISLAND"]


def read_forecast(spark):
    """Weather records published in the last hour; the newest version of each borough and time."""
    since_ms = int((datetime.now(timezone.utc) - timedelta(hours=1)).timestamp() * 1000)
    raw = (
        spark.read.format("kafka")
        .option("kafka.bootstrap.servers", KAFKA)
        .option("subscribe", WEATHER_TOPIC)
        .option("startingTimestamp", str(since_ms))
        .option("startingOffsetsByTimestampStrategy", "latest")
        .load()
    )
    # Each message holds an array of weather records (one per borough and hour),
    # so decode the array and explode it into one row per record.
    records = raw.select(
        F.col("timestamp").alias("received_at"),
        # Confluent wire format: skip the magic byte and 4-byte schema id
        from_avro(F.expr("substring(value, 6, length(value) - 5)"), load_avro_schema()).alias("batch"),
    ).select("received_at", F.explode("batch").alias("w")).select("received_at", "w.*")

    newest_first = Window.partitionBy("borough", "timestamp").orderBy(F.col("received_at").desc())
    return (
        records
        .withColumn("version", F.row_number().over(newest_first))
        .where(F.col("version") == 1)
        .drop("version", "received_at")
    )


def live_weather(forecast):
    """The newest record that isn't in the future (Manhattan), for the dashboard's live panel."""
    row = (
        forecast
        .withColumn("ts", F.to_timestamp("timestamp"))
        .where(F.upper(F.col("borough").cast("string")) == "MANHATTAN")
        .where(F.col("ts") <= F.current_timestamp())
        .orderBy(F.col("ts").desc())
        .select(
            F.date_format(F.to_utc_timestamp("ts", "America/New_York"), "yyyy-MM-dd'T'HH:mm:ss'Z'").alias("observed_at"),
            "latitude", "longitude", "temperature", "humidity", "precipitation",
            "wind_speed", "wind_gusts", "visibility",
        )
        .first()
    )
    if row is None:
        return None
    return {
        "observedAt": row.observed_at,
        "location": f"Manhattan ({row.latitude:.2f}, {row.longitude:.2f})",
        "temperature": round(row.temperature, 1),
        "relativeHumidity": row.humidity,
        "precipitation": round(max(row.precipitation, 0), 2),
        "windSpeed": round(row.wind_speed, 1),
        "windGusts": round(row.wind_gusts, 1),
        "visibility": row.visibility,
        "impact": None,
    }


def level_key(label):
    """The data's offense level name (any spelling or case) -> the API's key."""
    name = str(label).lower()
    if name.startswith("fel"):
        return "felony"
    if name.startswith("mis"):
        return "misdemeanor"
    if name.startswith("vio"):
        return "violation"
    return None


def predict_days(spark, forecast):
    """Returns (daily predictions per precinct and offense level, weather per day)."""
    today = spark.range(1).select(F.current_date()).first()[0]  # New York date
    hourly = (
        prepare_weather_data(forecast)
        .withColumn("date", F.to_date("hour"))
        .where((F.col("date") >= F.lit(today)) & (F.col("date") < F.lit(today + timedelta(days=DAYS))))
        .cache()
    )
    print("Forecast hours per day (24 = complete day):")
    hourly.groupBy("date").agg(F.countDistinct("hour").alias("hours")).orderBy("date").show()

    # One row per precinct x forecast hour x offense level, with the same columns as in training
    levels = PipelineModel.load(MODEL_PATH).stages[0].labelsArray[0]
    precincts = (
        spark.read.format("avro").load(PRECINCTS_PATH)
        .where(F.col("borough").isin(BOROUGHS))
        .dropDuplicates(["precinct"])
    )
    grid = (
        precincts
        .join(hourly, "borough")
        .withColumn("offense_level", F.explode(F.array(*[F.lit(level) for level in levels])))
        .withColumn("hour_of_day", F.hour("hour"))
        .withColumn("day_of_week", F.dayofweek("hour"))
        .withColumn("month", F.month("hour"))
    )

    predictions = predict_crimes(grid)

    baseline = spark.read.format("avro").load(BASELINE_PATH).select(
        "precinct", "offense_level", "weekday", "season", F.col("historical_average").alias("usual")
    )
    daily = (
        predictions
        .groupBy("precinct", "borough", "date", "offense_level")
        .agg(F.sum("predicted_crimes").alias("predicted"))
    )
    daily = (
        add_calendar_features(daily, "date")
        .join(baseline, ["precinct", "offense_level", "weekday", "season"], "left")
        .fillna({"usual": 0.0})
        .select("date", "precinct", "borough", "offense_level", "predicted", "usual")
        .cache()
    )

    day_weather = (
        hourly
        .groupBy("date")
        .agg(
            F.min("temperature").alias("temp_min"),
            F.max("temperature").alias("temp_max"),
            (F.sum("precipitation") / F.countDistinct("borough")).alias("precipitation"),
            F.max("wind_speed").alias("wind_max"),
        )
        .cache()
    )
    return daily, day_weather


def build_forecast_json(daily_rows, weather_rows, live):
    """The /api/forecast response (see docs/API.md in the frontend)."""
    areas = defaultdict(dict)  # date -> precinct -> area
    for r in daily_rows:
        key = level_key(r.offense_level)
        if key is None:
            continue
        precinct = int(float(r.precinct))
        area = areas[r.date].setdefault(precinct, {
            "precinct": precinct,
            "borough": r.borough,
            "predicted": {"felony": 0.0, "misdemeanor": 0.0, "violation": 0.0},
            "usual": {"felony": 0.0, "misdemeanor": 0.0, "violation": 0.0},
        })
        area["predicted"][key] += r.predicted
        area["usual"][key] += r.usual

    days = []
    for w in sorted(weather_rows, key=lambda w: w.date):
        if not areas[w.date]:
            continue
        day_areas = [areas[w.date][p] for p in sorted(areas[w.date])]
        for area in day_areas:
            for part in ("predicted", "usual"):
                area[part] = {k: round(v, 2) for k, v in area[part].items()}
        days.append({
            "date": w.date.isoformat(),
            "weather": {
                "tempMin": round(w.temp_min, 1),
                "tempMax": round(w.temp_max, 1),
                "precipitationSum": round(max(w.precipitation, 0), 1),
                "windSpeedMax": round(w.wind_max, 1),
            },
            "areas": day_areas,
        })

    return {
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "modelVersion": "random-forest",
        "liveWeather": live,
        "days": days,
    }


def save_for_hive(daily, day_weather):
    """The tables the report service reads through Hive."""
    (
        daily
        .groupBy("date", "borough", "precinct")
        .agg(F.sum("predicted").alias("predicted"), F.sum("usual").alias("usual"))
        .select(
            F.date_format("date", "yyyy-MM-dd").alias("forecast_date"),
            "borough",
            F.col("precinct").cast("int").alias("precinct"),
            F.col("predicted").cast("double").alias("predicted"),
            F.col("usual").cast("double").alias("usual"),
        )
        .write.mode("overwrite").format("avro").save(PREDICTIONS_PATH)
    )
    (
        day_weather
        .select(
            F.date_format("date", "yyyy-MM-dd").alias("forecast_date"),
            F.lit(None).cast("int").alias("weather_code"),
            F.col("temp_min").cast("double").alias("temp_min"),
            F.col("temp_max").cast("double").alias("temp_max"),
            F.col("precipitation").cast("double").alias("precipitation"),
        )
        .write.mode("overwrite").format("avro").save(WEATHER_FORECAST_PATH)
    )


def send_to_kafka(record_id, payload):
    """One Avro message {id, payload} on the output topic. The webserver stores it under `id`."""
    schema = json.dumps({
        "type": "record",
        "name": "Processed",
        "fields": [
            {"name": "id", "type": "string"},
            {"name": "payload", "type": "string"},
        ],
    })
    serializer = AvroSerializer(SchemaRegistryClient({"url": SCHEMA_REGISTRY_URL}), schema)
    value = serializer(
        {"id": record_id, "payload": json.dumps(payload)},
        SerializationContext(OUTPUT_TOPIC, MessageField.VALUE),
    )
    producer = Producer({"bootstrap.servers": KAFKA})
    producer.produce(OUTPUT_TOPIC, key=record_id, value=value)
    if producer.flush(30) > 0:
        raise RuntimeError(f"Could not send '{record_id}' to Kafka topic {OUTPUT_TOPIC}")


def main():
    spark = (
        SparkSession.builder
        .appName("NYC-Crime-Forecast")
        .config("spark.sql.session.timeZone", "America/New_York")
        .getOrCreate()
    )

    forecast = read_forecast(spark).cache()
    if forecast.isEmpty():
        raise RuntimeError(f"No weather in Kafka topic '{WEATHER_TOPIC}' from the last hour. Is the ingestion running?")

    daily, day_weather = predict_days(spark, forecast)
    payload = build_forecast_json(daily.collect(), day_weather.collect(), live_weather(forecast))

    save_for_hive(daily, day_weather)
    send_to_kafka("forecast", payload)
    print(f"Sent forecast for {[d['date'] for d in payload['days']]} to Kafka topic '{OUTPUT_TOPIC}'")

    spark.stop()


if __name__ == "__main__":
    main()
