FROM python:3.12-slim

WORKDIR /app

# Install dependencies
COPY src/ingestion/live_weather_ingestor/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

# Copy producer
COPY src/ingestion/live_weather_ingestor/live_weather_producer.py ./live_weather_producer.py

# Copy Avro schema
COPY src/schemas/avro/weather_ingestion.json ./schemas/avro/weather_ingestion.json

# Configure paths
ENV SCHEMA_PATH=/app/schemas/avro/weather_ingestion.json
ENV TOPIC="weather"
ENV KAFKA_SERVER="kafka:9092"
ENV SCHEMA_REGISTRY_URL="http://kafka-schema-registry:8081"

CMD ["python", "-u", "live_weather_producer.py"]
