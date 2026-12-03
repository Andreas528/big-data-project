import csv
import io
import os

from avro import schema
from avro.io import DatumWriter, BinaryEncoder
from kafka import KafkaProducer


# KAFKA
TOPIC = os.getenv("TOPIC", "weather")
KAFKA_SERVER = os.getenv("KAFKA_SERVER", "localhost:9092")

DATA_PATH = "weather_data.csv"

# AVRO
SCHEMA_PATH = os.getenv(
    "SCHEMA_PATH",
    "../../schemas/avro/weather_ingestion.json"
)
with open(SCHEMA_PATH, "r") as schema_file:
    SCHEMA = schema.parse(schema_file.read())

borough_mapping = {
    "Manhattan": {"latitude": 40.7831, "longitude": -73.9712, "timezone": "America/New_York"},
    "Brooklyn": {"latitude": 40.6782, "longitude": -73.9442, "timezone": "America/New_York"},
    "Queens": {"latitude": 40.7282, "longitude": -73.7949, "timezone": "America/New_York"},
    "Bronx": {"latitude": 40.8448, "longitude": -73.8648, "timezone": "America/New_York"},
    "Staten Island": {"latitude": 40.5795, "longitude": -74.1502, "timezone": "America/New_York"}
}

borough = {
    "MANHATTAN": "MANHATTAN",
    "BROOKLYN": "BROOKLYN",
    "STATEN_ISLAND": "STATEN_ISLAND",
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

    try:
        with open(DATA_PATH, "r", encoding="utf-8-sig", newline="") as data:
            reader = csv.reader(data, delimiter=",")

            # Read location metadata
            metadata_header = next(reader)
            metadata = next(reader)

            latitude = float(metadata[0])
            longitude = float(metadata[1])
            timezone = metadata[4]

            # Skip blank line
            next(reader)

            # Read weather observation headers
            weather_header = next(reader)

            # Process weather observations
            messages_sent = 0

            for row in reader:
                if not row:
                    continue

                if len(row) != 9:
                    print(f"Skipping malformed row: {row}")
                    continue

                record = {
                    "latitude": latitude,
                    "longitude": longitude,
                    "borough": borough.get(row[2].strip().upper(), "UNKNOWN"),
                    "timezone": timezone,
                    "date": row[0].split("T")[0],
                    "timestamp": row[0],
                    "temperature": float(row[1]),
                    "humidity": int(row[3]),
                    "precipitation": float(row[4]),
                    "wind_gusts": float(row[8]),
                    "rain": float(row[5]),
                    "snowfall": float(row[6]),
                    "wind_speed": float(row[7]),
                    "visibility": int(float(row[2])),
                }

                avro_message = serialize_avro(record)

                producer.send(TOPIC, value=avro_message)
                messages_sent += 1

        producer.flush()
        print(f"Finished sending {messages_sent} messages to Kafka.")

    finally:
        producer.close()


if __name__ == "__main__":
    main()