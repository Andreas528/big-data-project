
FROM python:3.12-slim

WORKDIR /app

# Install dependencies
COPY src/ingestion/crime_ingestor/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

# Copy producer
COPY src/ingestion/crime_ingestor/crime_producer.py ./crime_producer.py

# Copy Avro schema
COPY src/schemas/avro/crime_ingestion.json ./schemas/avro/crime_ingestion.json

# Copy dataset
COPY src/ingestion/crime_ingestor/NYPD_Complaint_Data.csv ./data/NYPD_Complaint_Data.csv

# Configure paths
ENV SCHEMA_PATH=/app/schemas/avro/crime_ingestion.json
ENV CSV_PATH=/app/data/NYPD_Complaint_Data.csv
ENV TOPIC="crime"
ENV KAFKA_SERVER="kafka:9092"
ENV SCHEMA_REGISTRY_URL="kafka-schema-registry:8081"

CMD ["python", "-u", "crime_producer.py"]
