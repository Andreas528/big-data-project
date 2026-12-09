import json
import random
import time
from datetime import datetime, timedelta, timezone

from confluent_kafka import Producer
from confluent_kafka.schema_registry import SchemaRegistryClient
from confluent_kafka.schema_registry.avro import AvroSerializer
from confluent_kafka.serialization import SerializationContext, MessageField

TOPIC = "placeholder-topic"  # use a topic that doesn't already hold weather_ingestion data
MODEL_VERSION = "gbt-2026-11-28"

schema_str = json.dumps({
    "type": "record",
    "name": "CrimeForecast",
    "fields": [
        {"name": "generatedAt", "type": "string"},
        {"name": "modelVersion", "type": "string"},
        {"name": "liveWeather", "type": {
            "type": "record", "name": "LiveWeather", "fields": [
                {"name": "observedAt", "type": "string"},
                {"name": "location", "type": "string"},
                {"name": "temperature", "type": "double"},
                {"name": "apparentTemperature", "type": "double"},
                {"name": "relativeHumidity", "type": "int"},
                {"name": "precipitation", "type": "double"},
                {"name": "windSpeed", "type": "double"},
                {"name": "windGusts", "type": "double"},
                {"name": "visibility", "type": "int"},
                {"name": "isDay", "type": "boolean"},
                {"name": "weatherCode", "type": "int"},
                {"name": "impact", "type": {
                    "type": "record", "name": "Impact", "fields": [
                        {"name": "percent", "type": "double"},
                        {"name": "drivers", "type": {"type": "array", "items": {
                            "type": "record", "name": "Driver", "fields": [
                                {"name": "label", "type": "string"},
                                {"name": "percent", "type": "double"},
                            ]}}},
                    ]}},
            ]}},
        {"name": "days", "type": {"type": "array", "items": {
            "type": "record", "name": "Day", "fields": [
                {"name": "date", "type": "string"},
                {"name": "weather", "type": {
                    "type": "record", "name": "DayWeather", "fields": [
                        {"name": "tempMin", "type": "double"},
                        {"name": "tempMax", "type": "double"},
                        {"name": "precipitationSum", "type": "double"},
                        {"name": "precipitationHours", "type": "int"},
                        {"name": "snowfallSum", "type": "double"},
                        {"name": "windSpeedMax", "type": "double"},
                        {"name": "weatherCode", "type": "int"},
                    ]}},
                {"name": "areas", "type": {"type": "array", "items": {
                    "type": "record", "name": "Area", "fields": [
                        {"name": "precinct", "type": "int"},
                        {"name": "borough", "type": "string"},
                        {"name": "predicted", "type": {
                            "type": "record", "name": "CrimeCounts", "fields": [
                                {"name": "felony", "type": "double"},
                                {"name": "misdemeanor", "type": "double"},
                                {"name": "violation", "type": "double"},
                            ]}},
                        {"name": "usual", "type": "CrimeCounts"},
                    ]}}},
            ]}}},
    ],
})

PRECINCTS = {
    "MANHATTAN": [1, 5, 6, 7, 9, 10, 13, 14, 17, 18, 19, 20, 22, 23, 24, 25, 26, 28, 30, 32, 33, 34],
    "BRONX": [40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 52],
    "BROOKLYN": [60, 61, 62, 63, 66, 67, 68, 69, 70, 71, 72, 73, 75, 76, 77, 78, 79, 81, 83, 84, 88, 90, 94],
    "QUEENS": list(range(100, 116)),
    "STATEN ISLAND": [120, 121, 122, 123],
}

WEATHER_CODES = [0, 1, 2, 3, 61, 63, 71]


def iso(dt):
    return dt.strftime("%Y-%m-%dT%H:%M:%S.000Z")


def baseline(precinct):
    """Stable 'usual' level per precinct so values don't jump between runs."""
    rng = random.Random(precinct)
    felony = rng.uniform(1.0, 10.0)
    return {
        "felony": felony,
        "misdemeanor": felony * rng.uniform(1.2, 2.5),
        "violation": felony * rng.uniform(0.3, 0.6),
    }


def make_area(precinct, borough, day_factor):
    base = baseline(precinct)
    usual = {k: round(v * random.uniform(0.97, 1.03), 2) for k, v in base.items()}
    predicted = {k: round(v * day_factor * random.uniform(0.93, 1.07), 2) for k, v in usual.items()}
    return {"precinct": precinct, "borough": borough, "predicted": predicted, "usual": usual}


def make_day(date):
    temp_min = round(random.uniform(-5, 10), 1)
    temp_max = round(temp_min + random.uniform(4, 10), 1)
    rainy = random.random() < 0.4
    precip_hours = random.randint(1, 12) if rainy else 0
    day_factor = 1 + (temp_max - 10) * 0.005  # warmer -> slightly more crime
    return {
        "date": date.strftime("%Y-%m-%d"),
        "weather": {
            "tempMin": temp_min,
            "tempMax": temp_max,
            "precipitationSum": round(random.uniform(0.3, 5), 1) if rainy else 0.0,
            "precipitationHours": precip_hours,
            "snowfallSum": 0.0,
            "windSpeedMax": float(random.randint(10, 45)),
            "weatherCode": 61 if rainy else random.choice([0, 1, 2, 3]),
        },
        "areas": [
            make_area(p, borough, day_factor)
            for borough, precincts in PRECINCTS.items()
            for p in precincts
        ],
    }


def make_forecast():
    now = datetime.now(timezone.utc)
    temp = round(random.uniform(-5, 20), 1)
    temp_impact = round(random.uniform(-3, 3), 1)
    return {
        "generatedAt": iso(now),
        "modelVersion": MODEL_VERSION,
        "liveWeather": {
            "observedAt": iso(now - timedelta(minutes=10)),
            "location": "Brooklyn (40.65, -73.95)",
            "temperature": temp,
            "apparentTemperature": round(temp - random.uniform(0, 3), 1),
            "relativeHumidity": random.randint(30, 95),
            "precipitation": 0.0,
            "windSpeed": float(random.randint(3, 30)),
            "windGusts": float(random.randint(15, 45)),
            "visibility": 24000,
            "isDay": 7 <= now.hour < 17,
            "weatherCode": random.choice(WEATHER_CODES),
            "impact": {
                "percent": temp_impact,
                "drivers": [{"label": "Temperature", "percent": temp_impact}],
            },
        },
        "days": [make_day(now + timedelta(days=d)) for d in range(3)],
    }


registry = SchemaRegistryClient({"url": "http://localhost:8081"})
serializer = AvroSerializer(registry, schema_str)
producer = Producer({"bootstrap.servers": "localhost:9092"})


def delivery_report(err, msg):
    if err:
        print(f"Delivery failed: {err}")
    else:
        print(f"Delivered to {msg.topic()} [partition {msg.partition()}] @ offset {msg.offset()}")


for _ in range(5):
    producer.produce(
        topic=TOPIC,
        key="forecast",
        value=serializer(make_forecast(), SerializationContext(TOPIC, MessageField.VALUE)),
        on_delivery=delivery_report,
    )
    producer.poll(0)
    time.sleep(5)

producer.flush()
