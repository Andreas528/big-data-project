#!/usr/bin/env python3
"""Set up a Kafka -> Confluent Avro stream for the `live-weather` topic.

This client deliberately does no data processing. It only exposes a decoded
Structured Streaming DataFrame via ``read_weather_stream()``. The MLlib job will
consume that DataFrame once it is ready.

Run on the Kubernetes cluster:

  spark-submit \
    --master spark://spark-master-svc:7077 \
    --packages org.apache.spark:spark-sql-kafka-0-10_2.12:3.5.2,org.apache.spark:spark-avro_2.12:3.5.2 \
    weather_kafka_avro_stream.py

Environment variables:
  KAFKA_BOOTSTRAP_SERVERS       default: kafka:9092
  KAFKA_TOPIC                   default: live-weather
  KAFKA_SCHEMA_REGISTRY_URL     default: http://kafka-schema-registry:8081
  KAFKA_STARTING_OFFSETS        default: latest
  WEATHER_AVRO_SCHEMA_FILE      optional local .avsc fallback
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from pathlib import Path

from pyspark.sql import DataFrame, SparkSession
from pyspark.sql import functions as F
from pyspark.sql.avro.functions import from_avro


KAFKA_BOOTSTRAP_SERVERS = os.getenv("KAFKA_BOOTSTRAP_SERVERS", "kafka:9092")
KAFKA_TOPIC = os.getenv("KAFKA_TOPIC", "live-weather")
SCHEMA_REGISTRY_URL = os.getenv(
    "KAFKA_SCHEMA_REGISTRY_URL", "http://kafka-schema-registry:8081"
)
STARTING_OFFSETS = os.getenv("KAFKA_STARTING_OFFSETS", "latest")
LOCAL_SCHEMA_FILE = os.getenv("WEATHER_AVRO_SCHEMA_FILE", "")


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

    The MLlib job should take this DataFrame as its input.
    """
    schema_json = load_avro_schema()

    raw = (
        spark.readStream.format("kafka")
        .option("kafka.bootstrap.servers", KAFKA_BOOTSTRAP_SERVERS)
        .option("subscribe", KAFKA_TOPIC)
        .option("startingOffsets", STARTING_OFFSETS)
        .option("failOnDataLoss", "false")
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


def main() -> None:
    spark = SparkSession.builder.appName("WeatherKafkaAvroStream").getOrCreate()
    spark.sparkContext.setLogLevel("WARN")

    weather = read_weather_stream(spark)

    # Temporary sink so the connection can be verified. Replace this block with
    # the MLlib job once it is available.
    (
        weather.writeStream.outputMode("append")
        .format("console")
        .option("truncate", "false")
        .start()
        .awaitTermination()
    )


if __name__ == "__main__":
    main()
