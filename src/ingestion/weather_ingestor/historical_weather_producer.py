import csv
import os

from confluent_kafka import Producer
from confluent_kafka.serialization import SerializationContext, MessageField
from confluent_kafka.schema_registry import SchemaRegistryClient
from confluent_kafka.schema_registry.avro import AvroSerializer


# KAFKA
TOPIC = os.getenv("TOPIC", "historical-weather")
KAFKA_SERVER = os.getenv("KAFKA_SERVER", "localhost:9092")

# SCHEMA REGISTRY
SCHEMA_REGISTRY_URL = os.getenv(
    "SCHEMA_REGISTRY_URL",
    "http://localhost:8081"
)

CSV_PATH = os.getenv("CSV_PATH", "./weather_data.csv")
SCHEMA_PATH = os.getenv(
    "SCHEMA_PATH",
    "../../schemas/avro/historical_weather_ingestion.json"
)

# LOAD AVRO SCHEMA
with open(SCHEMA_PATH, "r", encoding="utf-8") as schema_file:
    SCHEMA_STR = schema_file.read()

# INITIALIZE SCHEMA REGISTRY CLIENT
schema_registry_client = SchemaRegistryClient({
    "url": SCHEMA_REGISTRY_URL
})

# INITIALIZE AVRO SERIALIZER
avro_serializer = AvroSerializer(
    schema_registry_client=schema_registry_client,
    schema_str=SCHEMA_STR
)

borough_mapping = {
    0: "MANHATTAN",
    1: "BROOKLYN",
    2: "STATEN_ISLAND",
    3: "QUEENS",
    4: "BRONX"
}

def delivery_report(err, msg):
    """Called once for each produced message."""

    if err is not None:
        print(f"Message delivery failed: {err}")

def main():
    producer = Producer({
        "bootstrap.servers": KAFKA_SERVER
    })

    print("Starting Kafka producer...")

    count = 0

    try:
        with open(CSV_PATH, "r", encoding="utf-8-sig", newline="") as data:
            reader = csv.reader(data, delimiter=",")

            # Read location metadata header
            next(reader)

            # Read location metadata
            boroughs = {}

            for row in reader:
                if not row:
                    break

                borough_id = int(row[0])

                if borough_id not in borough_mapping:
                    raise ValueError(f"Unknown location ID: {borough_id}")

                boroughs[borough_id] = {
                    "latitude": float(row[1]),
                    "longitude": float(row[2]),
                    "timezone": "America/New_York",
                    "borough": borough_mapping[borough_id]
                }

            if set(boroughs) != set(borough_mapping):
                raise ValueError(
                    f"Expected location IDs {set(borough_mapping)}, "
                    f"found {set(boroughs)}"
                )

            # Skip weather observation header
            next(reader)

            # Process weather observations
            for row in reader:
                if not row:
                    continue

                if len(row) != 10:
                    print(f"Skipping malformed row: {row}")
                    continue

                location_id = int(row[0])

                if location_id not in boroughs:
                    print(f"Skipping unknown location ID: {location_id}")
                    continue

                location = boroughs[location_id]

                record = {
                    "latitude": location["latitude"],
                    "longitude": location["longitude"],
                    "borough": location["borough"],
                    "timezone": location["timezone"],
                    "date": row[1].split("T")[0],
                    "timestamp": row[1],
                    "temperature": float(row[2]),
                    "humidity": int(row[3]),
                    "precipitation": float(row[4]),
                    "rain": float(row[5]),
                    "snowfall": float(row[6]),
                    "visibility": int(float(row[7])),
                    "wind_speed": float(row[8]),
                    "wind_gusts": float(row[9])
                }

                avro_message = avro_serializer(
                    record,
                    SerializationContext(TOPIC, MessageField.VALUE)
                )

                producer.produce(
                    topic=TOPIC,
                    value=avro_message,
                    on_delivery=delivery_report
                )

                producer.poll(0)

                count += 1

                if count % 1000 == 0:
                    print(f"Produced {count} messages...")

        remaining = producer.flush(timeout=120)

        if remaining > 0:
            raise RuntimeError(
                f"{remaining} messages were not delivered before timeout."
            )

        print(f"Finished producing {count} messages to topic '{TOPIC}'.")

    finally:
        producer.flush(timeout=30)
        

if __name__ == "__main__":
    main()  