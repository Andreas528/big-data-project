import csv

from avro import schema
from avro.datafile import DataFileWriter
from avro.io import DatumWriter

SCHEMA_PATH = "../../schemas/avro/crime_ingestion.json"

with open(SCHEMA_PATH, "r") as schema_file:
    SCHEMA = schema.parse(schema_file.read())

# To send messages synchronously
#KAFKA = KafkaProducer()
#TOPIC = "crime_data"

borough_mapping = {
    "MANHATTAN": "MANHATTAN",
    "BROOKLYN": "BROOKLYN",
    "STATEN ISLAND": "STATEN_ISLAND",
    "QUEENS": "QUEENS",
    "BRONX": "BRONX"
}

def main():
    print("Start")

    with open("NYPD_Complaint_Data.csv", "r", encoding="utf-8") as data:
        reader = csv.reader(data, delimiter=",")

        # Skip header
        next(reader)

        with open("crime.avro", "wb") as file:
            writer = DataFileWriter(
                file,
                DatumWriter(),
                SCHEMA
            )

            try:
                for row in reader:
                    record = {
                        "precinct": int(row[1]) if row[1] else 0,
                        "borough": borough_mapping.get(row[2], "UNKNOWN"),
                        "date": row[3],
                        "timestamp": row[4],
                        "level_of_offense": row[13] if row[13] else "UNKNOWN",
                        "latitude": float(row[32]) if row[32] else 0.0,
                        "longitude": float(row[33]) if row[33] else 0.0
                    }

                    writer.append(record)

            finally:
                writer.close()

    print("Finished writing crime.avro")


if __name__ == "__main__":
    main()
