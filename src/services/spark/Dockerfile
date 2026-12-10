# Build from the repository root (the Avro schema is outside this folder):
#   docker buildx build --platform linux/amd64 -f src/services/spark/Dockerfile -t <image> .

# Use EXACTLY the image your Spark cluster runs, so the Spark and Python versions match.
FROM docker.io/bitnamilegacy/spark:3.5.2-debian-12-r1

# numpy: pyspark.ml needs it on the driver
# confluent-kafka: predict.py sends the result to Kafka with it
USER root
RUN pip install --no-cache-dir numpy "confluent-kafka[avro,schemaregistry]"
USER 1001

WORKDIR /app
COPY src/services/spark/ .

# Avro schema of the messages the stream sends to `processed`
COPY src/schemas/avro/crime_prediction.json ./schemas/avro/crime_prediction.json
ENV PREDICTION_SCHEMA_PATH=/app/schemas/avro/crime_prediction.json
