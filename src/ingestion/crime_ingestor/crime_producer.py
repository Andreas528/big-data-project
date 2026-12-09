import csv
import os
from datetime import datetime

from confluent_kafka import Producer
from confluent_kafka.serialization import SerializationContext, MessageField
from confluent_kafka.schema_registry import SchemaRegistryClient
from confluent_kafka.schema_registry.avro import AvroSerializer

# KAFKA CONFIGURATION
TOPIC = os.getenv("TOPIC", "crime")
KAFKA_SERVER = os.getenv("KAFKA_SERVER", "kafka:9092")

# SCHEMA REGISTRY CONFIGURATION
SCHEMA_REGISTRY_URL = os.getenv(
    "SCHEMA_REGISTRY_URL",
    "http://kafka-schema-registry:8081"
)

# FILE CONFIGURATION
CSV_PATH = os.getenv("CSV_PATH", "./NYPD_Complaint_Data.csv")
SCHEMA_PATH = os.getenv(
    "SCHEMA_PATH",
    "../../schemas/avro/crime_ingestion.json"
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


# BOROUGH MAPPING
borough_mapping = {
    "MANHATTAN": "MANHATTAN",
    "BROOKLYN": "BROOKLYN",
    "STATEN ISLAND": "STATEN_ISLAND",
    "QUEENS": "QUEENS",
    "BRONX": "BRONX"
}


def delivery_report(err, msg):
    """Called once for each produced message."""

    if err is not None:
        print(f"Message delivery failed: {err}")


def main():

    producer = Producer({
        "bootstrap.servers": KAFKA_SERVER
    })

    print("Starting Confluent Kafka producer...")

    count = 0

    try:
        with open(CSV_PATH, "r", encoding="utf-8") as data:

            reader = csv.reader(data, delimiter=",")
            next(reader)  # Skip header

            for row in reader:

                if len(row) < 34:
                    print(f"Skipping malformed row: {count}")
                    continue

                # Convert the data and time to match weather data
                dt = datetime.strptime(row[3] + " " + row[4], "%m/%d/%Y %H:%M:%S")

                record = {
                    "precinct": int(row[1]) if row[1] else 0,
                    "borough": borough_mapping.get(
                        row[2].strip().upper(),
                        "UNKNOWN"
                    ),
                    "date": dt.strftime("%Y-%m-%d"),
                    "timestamp": dt.isoformat(),
                    "level_of_offense": (
                        row[13].strip()
                    ),
                    "latitude": float(row[32]) if row[32] else 0.0,
                    "longitude": float(row[33]) if row[33] else 0.0
                }

                # SERIALIZE USING CONFLUENT AVRO SERIALIZER
                avro_message = avro_serializer(
                    record,
                    SerializationContext(TOPIC, MessageField.VALUE)
                )

                # SEND TO KAFKA
                producer.produce(
                    topic=TOPIC,
                    value=avro_message,
                    on_delivery=delivery_report
                )

                # Trigger delivery callbacks and serve queued messages
                producer.poll(0)

                count += 1

                if count % 1000 == 0:
                    print(f"Sent {count} records")

        # Wait for all messages to be delivered
        remaining = producer.flush(timeout=120)

        if remaining:
            raise RuntimeError(
                f"{remaining} messages were not delivered"
            )

        print(f"Finished! Sent {count} records to Kafka.")

    finally:
        producer.flush(timeout=30)


if __name__ == "__main__":
    main()
