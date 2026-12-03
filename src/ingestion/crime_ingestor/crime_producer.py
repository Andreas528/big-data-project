import csv
import io
import os

from avro import schema
from avro.io import DatumWriter, BinaryEncoder
from kafka import KafkaProducer

# KAFKA
TOPIC = os.getenv("TOPIC", "crime")
KAFKA_SERVER = os.getenv("KAFKA_SERVER", "kafka:9092")

# AVRO
CSV_PATH = os.getenv("CSV_PATH", "./NYPD_Complaint_Data.csv")
SCHEMA_PATH = os.getenv("SCHEMA_PATH", "../../schemas/avro/crime_ingestion.json")
with open(SCHEMA_PATH, "r") as schema_file:
    SCHEMA = schema.parse(schema_file.read())

borough_mapping = {
    "MANHATTAN": "MANHATTAN",
    "BROOKLYN": "BROOKLYN",
    "STATEN ISLAND": "STATEN_ISLAND",
    "QUEENS": "QUEENS",
    "BRONX": "BRONX"
}

def serialize_avro(record):
    """Serialize a Python dictionary into Avro binary data."""
    bytes_writer = io.BytesIO()

    encoder = BinaryEncoder(bytes_writer)
    writer = DatumWriter(SCHEMA)

    writer.write(record, encoder)

    return bytes_writer.getvalue()

def main():
    producer = KafkaProducer(
        bootstrap_servers=[KAFKA_SERVER],
        retries=3
    )

    print("Starting Kafka producer...")
    count = 0

    try:
        with open(CSV_PATH,"r",encoding="utf-8") as data:
            reader = csv.reader(data, delimiter=",")
            next(reader)  # Skip header

            for row in reader:

                if len(row) < 34:
                    print(f"Skipping malformed row {count}: {row}")
                    continue

                record = {
                    "precinct": int(row[1]) if row[1] else 0,
                    "borough": borough_mapping.get(row[2].strip().upper(), "UNKNOWN"),
                    "date": row[3],
                    "timestamp": row[4],
                    "level_of_offense": row[13].strip(),
                    "latitude": float(row[32]) if row[32] else 0.0,
                    "longitude": float(row[33]) if row[33] else 0.0
                }

                # Serialize Python dictionary to Avro bytes
                avro_message = serialize_avro(record)

                # Send serialized message to Kafka
                producer.send(
                    TOPIC,
                    value=avro_message
                ).get(timeout=10)

                count += 1

                if count % 1000 == 0:
                    print(f"Sent {count} records")

        # Wait until all messages have been delivered
        producer.flush()

        print(f"Finished! Sent {count} records to Kafka.")

    finally:
        producer.close()


if __name__ == "__main__":
    main()