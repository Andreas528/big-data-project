# Use EXACTLY the image your Spark cluster runs, so the Spark and Python versions match.
# Find it with:
#   kubectl get pod spark-master-0 -o jsonpath='{.spec.containers[0].image}'
FROM docker.io/bitnamilegacy/spark:3.5.2-debian-12-r1

# pyspark.ml needs numpy on the driver
USER root
RUN pip install --no-cache-dir numpy
USER 1001

WORKDIR /app
COPY . .