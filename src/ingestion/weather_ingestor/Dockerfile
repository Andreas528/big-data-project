FROM python:3.12-slim

WORKDIR /app

# Install dependencies
COPY src/ingestion/weather_ingestor/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

# Copy producer
COPY src/ingestion/weather_ingestor/historical_weather_producer.py ./historical_weather_producer.py

# Copy Avro schema
COPY src/schemas/avro/historical_weather_ingestion.json ./schemas/avro/historical_weather_ingestion.json

# Copy dataset
COPY src/ingestion/weather_ingestor/weather_data.csv ./data/weather_data.csv

# Configure paths
ENV SCHEMA_PATH=/app/schemas/avro/historical_weather_ingestion.json
ENV CSV_PATH=/app/data/weather_data.csv
ENV TOPIC="weather"
ENV KAFKA_SERVER="kafka:9092"
ENV SCHEMA_REGISTRY_URL="http://kafka-schema-registry:8081"

CMD ["python", "-u", "historical_weather_producer.py"]