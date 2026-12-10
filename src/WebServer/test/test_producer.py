import math
import os
import random
import time
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from confluent_kafka import Producer
from confluent_kafka.schema_registry import SchemaRegistryClient
from confluent_kafka.schema_registry.avro import AvroSerializer
from confluent_kafka.serialization import SerializationContext, MessageField

from Kafka.config import topic, config, schema_registry_url

TOPIC = topic  # must be the same topic the webserver reads (PREDICTION_TOPIC)
BOOTSTRAP = config("BOOTSTRAP")
REGISTRY_URL = schema_registry_url
MESSAGES = int(os.getenv("MESSAGES", "5"))
DAYS = int(os.getenv("DAYS", "3"))
# Adds an UNKNOWN borough (no precincts) to every hour, to see how the webserver handles it.
INCLUDE_UNKNOWN = os.getenv("INCLUDE_UNKNOWN", "0") == "1"
NY = ZoneInfo("America/New_York")

# The schema of the crime_prediction topic (same as the schema file of the project).
schema_str = """
{
  "type": "record",
  "name": "crime_prediction",
  "namespace": "com.crimeprediction",
  "fields": [
    {"name": "generated_at", "type": {"type": "long", "logicalType": "timestamp-micros"}},
    {"name": "days", "type": {"type": "array", "items": {
      "type": "record", "name": "day", "fields": [
        {"name": "date", "type": {"type": "int", "logicalType": "date"}},
        {"name": "hours", "type": {"type": "array", "items": {
          "type": "record", "name": "hour", "fields": [
            {"name": "timestamp", "type": {"type": "long", "logicalType": "timestamp-micros"}},
            {"name": "boroughs", "type": {"type": "array", "items": {
              "type": "record", "name": "borough_prediction", "fields": [
                {"name": "borough", "type": {"type": "enum", "name": "borough",
                  "symbols": ["MANHATTAN", "BROOKLYN", "STATEN_ISLAND", "QUEENS", "BRONX", "UNKNOWN"]}},
                {"name": "weather", "type": {"type": "record", "name": "weather", "fields": [
                  {"name": "latitude", "type": "float"},
                  {"name": "longitude", "type": "float"},
                  {"name": "timezone", "type": "string"},
                  {"name": "temperature", "type": "float"},
                  {"name": "humidity", "type": "int"},
                  {"name": "precipitation", "type": "float"},
                  {"name": "wind_gusts", "type": "float"},
                  {"name": "rain", "type": "float"},
                  {"name": "snowfall", "type": "float"},
                  {"name": "wind_speed", "type": "float"},
                  {"name": "visibility", "type": "int"}
                ]}},
                {"name": "precincts", "type": {"type": "array", "items": {
                  "type": "record", "name": "precinct_prediction", "fields": [
                    {"name": "precinct", "type": "int"},
                    {"name": "offense_levels", "type": {"type": "array", "items": {
                      "type": "record", "name": "offense_prediction", "fields": [
                        {"name": "offense_level", "type": "string"},
                        {"name": "usual", "type": "float"},
                        {"name": "predicted", "type": "float"}
                      ]}}}
                  ]}}}
              ]}}}
          ]}}}
      ]}}}
  ]
}
"""

PRECINCTS = {
    "MANHATTAN": [1, 5, 6, 7, 9, 10, 13, 14, 17, 18, 19, 20, 22, 23, 24, 25, 26, 28, 30, 32, 33, 34],
    "BRONX": [40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 52],
    "BROOKLYN": [60, 61, 62, 63, 66, 67, 68, 69, 70, 71, 72, 73, 75, 76, 77, 78, 79, 81, 83, 84, 88, 90, 94],
    "QUEENS": list(range(100, 116)),
    "STATEN_ISLAND": [120, 121, 122, 123],
}
COORDS = {
    "MANHATTAN": (40.78, -73.97),
    "BRONX": (40.85, -73.87),
    "BROOKLYN": (40.65, -73.95),
    "QUEENS": (40.73, -73.79),
    "STATEN_ISLAND": (40.58, -74.15),
    "UNKNOWN": (40.71, -74.01),
}
OFFENSE_LEVELS = ["FELONY", "MISDEMEANOR", "VIOLATION"]


def baseline(precinct):
    """Stable expected crimes per DAY for each offense level, so values don't jump between runs."""
    rng = random.Random(precinct)
    felony = rng.uniform(5.0, 15.0)
    return {
        "FELONY": felony,
        "MISDEMEANOR": felony * rng.uniform(1.2, 2.5),
        "VIOLATION": felony * rng.uniform(0.3, 0.6),
    }


def hour_share(hour_of_day):
    """Share of a day's crimes in this hour (sums to about 1 over 24 hours)."""
    return (1 + 0.5 * math.sin((hour_of_day - 9) / 24 * 2 * math.pi)) / 24


def make_weather(borough, local_hour, day_temp, rainy):
    lat, lon = COORDS[borough]
    temp = day_temp + 4 * math.sin((local_hour - 9) / 24 * 2 * math.pi) + random.uniform(-0.5, 0.5)
    raining = rainy and random.random() < 0.6
    rain = round(random.uniform(0.1, 1.5), 2) if raining else 0.0
    snow = round(rain * 1.0, 2) if (raining and temp < 0) else 0.0
    return {
        "latitude": lat,
        "longitude": lon,
        "timezone": "America/New_York",
        "temperature": round(temp, 1),
        "humidity": random.randint(40, 95),
        "precipitation": rain,  # mm
        "wind_gusts": round(random.uniform(15, 45), 1),
        "rain": rain,
        "snowfall": snow,
        "wind_speed": round(random.uniform(3, 30), 1),
        "visibility": random.choice([10000, 16000, 24000]),
    }


def make_hour(timestamp, local_hour, day_temp, rainy, day_factor):
    boroughs = []
    for borough, precincts in PRECINCTS.items():
        boroughs.append({
            "borough": borough,
            "weather": make_weather(borough, local_hour, day_temp, rainy),
            "precincts": [
                {
                    "precinct": p,
                    "offense_levels": [
                        {
                            "offense_level": level,
                            "usual": round(base * hour_share(local_hour), 4),
                            "predicted": round(base * hour_share(local_hour) * day_factor * random.uniform(0.93, 1.07),
                                               4),
                        }
                        for level, base in baseline(p).items()
                    ],
                }
                for p in precincts
            ],
        })
    if INCLUDE_UNKNOWN:
        boroughs.append({"borough": "UNKNOWN", "weather": make_weather("UNKNOWN", local_hour, day_temp, rainy),
                         "precincts": []})
    return {"timestamp": timestamp, "boroughs": boroughs}


def make_day(day_date):
    day_temp = random.uniform(-3, 12)
    rainy = random.random() < 0.4
    day_factor = 1 + (day_temp - 8) * 0.005  # warmer -> slightly more crime
    start = datetime(day_date.year, day_date.month, day_date.day, tzinfo=NY).astimezone(timezone.utc)
    return {
        "date": day_date,
        "hours": [
            make_hour(start + timedelta(hours=h), h, day_temp, rainy, day_factor)
            for h in range(24)
        ],
    }


def make_prediction():
    today = datetime.now(NY).date()  # days are New York days
    return {
        "generated_at": datetime.now(timezone.utc),
        "days": [make_day(today + timedelta(days=d)) for d in range(DAYS)],
    }


if __name__ == "__main__":
    registry = SchemaRegistryClient({"url": REGISTRY_URL})
    serializer = AvroSerializer(registry, schema_str)
    producer = Producer({"bootstrap.servers": BOOTSTRAP})


    def delivery_report(err, msg):
        if err:
            print(f"Delivery failed: {err}")
        else:
            print(f"Delivered {len(msg.value())} bytes to {msg.topic()} "
                  f"[partition {msg.partition()}] @ offset {msg.offset()}")


    for _ in range(MESSAGES):
        producer.produce(
            topic=TOPIC,
            value=serializer(make_prediction(), SerializationContext(TOPIC, MessageField.VALUE)),
            on_delivery=delivery_report,
        )
        producer.poll(0)
        time.sleep(5)

    producer.flush()
