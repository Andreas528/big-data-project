# Use EXACTLY the image your Spark cluster runs, so the Spark and Python versions match.
FROM docker.io/bitnamilegacy/spark:3.5.2-debian-12-r1

# numpy: pyspark.ml needs it on the driver
# confluent-kafka: predict.py sends the result to Kafka with it
USER root
RUN pip install --no-cache-dir numpy "confluent-kafka[avro,schemaregistry]"
USER 1001

WORKDIR /app
COPY . .
