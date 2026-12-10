#!/usr/bin/env bash
#
# Deploy the weather Kafka/Avro Spark streaming client to Kubernetes.
#
# Creates a ConfigMap containing the Python script, then starts a Kubernetes Job
# that runs spark-submit against the in-cluster Spark master.
#
# Usage:
#   ./deploy.sh
#   ACTION=delete ./deploy.sh
#   FOLLOW_LOGS=1 ./deploy.sh
#
# Optional overrides:
#   NAMESPACE=bd-gr-03 ./deploy.sh
#   JOB_NAME=weather-kafka-avro-stream ./deploy.sh
#   SPARK_MASTER=spark://spark-master-svc:7077 ./deploy.sh
#   SPARK_IMAGE=docker.io/bitnamilegacy/spark:3.5.2-debian-12-r1 ./deploy.sh
#   KAFKA_STARTING_OFFSETS=earliest ./deploy.sh
#   WEATHER_AVRO_SCHEMA_FILE=../../schemas/avro/weather_ingestion.json ./deploy.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

NAMESPACE="${NAMESPACE:-$(kubectl config view --minify -o jsonpath='{..namespace}' 2>/dev/null || true)}"
NAMESPACE="${NAMESPACE:-default}"

JOB_NAME="${JOB_NAME:-weather-kafka-avro-stream}"
CONFIG_MAP="${CONFIG_MAP:-${JOB_NAME}-script}"
SCRIPT_NAME="weather_kafka_avro_stream.py"
LOCAL_SCRIPT="${LOCAL_SCRIPT:-${SCRIPT_DIR}/${SCRIPT_NAME}}"

SPARK_MASTER="${SPARK_MASTER:-spark://spark-master-svc:7077}"
SPARK_IMAGE="${SPARK_IMAGE:-docker.io/bitnamilegacy/spark:3.5.2-debian-12-r1}"
SERVICE_ACCOUNT="${SERVICE_ACCOUNT:-spark}"
SPARK_PACKAGES="${SPARK_PACKAGES:-org.apache.spark:spark-sql-kafka-0-10_2.12:3.5.2,org.apache.spark:spark-avro_2.12:3.5.2}"

KAFKA_BOOTSTRAP_SERVERS="${KAFKA_BOOTSTRAP_SERVERS:-kafka:9092}"
KAFKA_TOPIC="${KAFKA_TOPIC:-live-weather}"
KAFKA_SCHEMA_REGISTRY_URL="${KAFKA_SCHEMA_REGISTRY_URL:-http://kafka-schema-registry:8081}"
KAFKA_STARTING_OFFSETS="${KAFKA_STARTING_OFFSETS:-latest}"
WEATHER_AVRO_SCHEMA_FILE="${WEATHER_AVRO_SCHEMA_FILE:-}"

FOLLOW_LOGS="${FOLLOW_LOGS:-0}"
WAIT_TIMEOUT="${WAIT_TIMEOUT:-300}"
ACTION="${ACTION:-deploy}"

command -v kubectl >/dev/null 2>&1 || {
  echo "Missing required command: kubectl" >&2
  exit 1
}

echo "Namespace:    $NAMESPACE"
echo "Job:          $JOB_NAME"
echo "Spark master: $SPARK_MASTER"
echo "Image:        $SPARK_IMAGE"

if [ "$ACTION" = "delete" ]; then
  echo
  echo "==> Deleting Job and ConfigMap"
  kubectl -n "$NAMESPACE" delete job "$JOB_NAME" --ignore-not-found --wait=true
  kubectl -n "$NAMESPACE" delete configmap "$CONFIG_MAP" --ignore-not-found
  echo "Deleted."
  exit 0
fi

[ "$ACTION" = "deploy" ] || {
  echo "Unknown ACTION: $ACTION (expected deploy or delete)" >&2
  exit 1
}

[ -f "$LOCAL_SCRIPT" ] || {
  echo "Spark script not found: $LOCAL_SCRIPT" >&2
  exit 1
}

echo
echo "==> Replacing existing Job (if any)"
kubectl -n "$NAMESPACE" delete job "$JOB_NAME" --ignore-not-found --wait=true --timeout=60s

echo
echo "==> Creating ConfigMap with the Spark script"
CONFIG_MAP_ARGS=(--from-file="${SCRIPT_NAME}=${LOCAL_SCRIPT}")
POD_SCHEMA_PATH=""

if [ -n "$WEATHER_AVRO_SCHEMA_FILE" ]; then
  [ -f "$WEATHER_AVRO_SCHEMA_FILE" ] || {
    echo "Schema file not found: $WEATHER_AVRO_SCHEMA_FILE" >&2
    exit 1
  }
  CONFIG_MAP_ARGS+=(--from-file="weather.avsc=${WEATHER_AVRO_SCHEMA_FILE}")
  POD_SCHEMA_PATH="/opt/spark-jobs/weather.avsc"
fi

kubectl -n "$NAMESPACE" create configmap "$CONFIG_MAP" \
  "${CONFIG_MAP_ARGS[@]}" \
  --dry-run=client -o yaml \
  | kubectl -n "$NAMESPACE" apply -f -

EXTRA_ENV=""
if [ -n "$POD_SCHEMA_PATH" ]; then
  EXTRA_ENV="
            - name: WEATHER_AVRO_SCHEMA_FILE
              value: \"${POD_SCHEMA_PATH}\""
fi

echo
echo "==> Creating Job"
kubectl -n "$NAMESPACE" apply -f - <<EOF
apiVersion: batch/v1
kind: Job
metadata:
  name: ${JOB_NAME}
  labels:
    app: ${JOB_NAME}
spec:
  backoffLimit: 0
  template:
    metadata:
      labels:
        app: ${JOB_NAME}
    spec:
      serviceAccountName: ${SERVICE_ACCOUNT}
      restartPolicy: Never
      securityContext:
        runAsUser: 1001
        runAsGroup: 1001
        runAsNonRoot: true
        fsGroup: 1001
      volumes:
        - name: script
          configMap:
            name: ${CONFIG_MAP}
        - name: tmp
          emptyDir: {}
      containers:
        - name: spark-submit
          image: ${SPARK_IMAGE}
          imagePullPolicy: IfNotPresent
          command: ["/bin/bash", "-c"]
          args:
            - |
              set -e
              exec spark-submit --master "${SPARK_MASTER}" --packages "${SPARK_PACKAGES}" --conf spark.jars.ivy=/tmp/ivy /opt/spark-jobs/${SCRIPT_NAME}
          env:
            - name: KAFKA_BOOTSTRAP_SERVERS
              value: "${KAFKA_BOOTSTRAP_SERVERS}"
            - name: KAFKA_TOPIC
              value: "${KAFKA_TOPIC}"
            - name: KAFKA_SCHEMA_REGISTRY_URL
              value: "${KAFKA_SCHEMA_REGISTRY_URL}"
            - name: KAFKA_STARTING_OFFSETS
              value: "${KAFKA_STARTING_OFFSETS}"${EXTRA_ENV}
          volumeMounts:
            - name: script
              mountPath: /opt/spark-jobs
              readOnly: true
            - name: tmp
              mountPath: /tmp
EOF

echo
echo "==> Waiting for the driver pod to be ready"
if ! kubectl -n "$NAMESPACE" wait \
  --for=condition=Ready pod \
  -l "job-name=${JOB_NAME}" \
  --timeout="${WAIT_TIMEOUT}s" 2>/dev/null; then
  echo "Pod did not become Ready within ${WAIT_TIMEOUT}s; check logs below." >&2
fi

echo
echo "==> Status"
kubectl -n "$NAMESPACE" get job "$JOB_NAME"
kubectl -n "$NAMESPACE" get pods -l "job-name=${JOB_NAME}" -o wide

echo
echo "Logs:"
echo "  kubectl -n ${NAMESPACE} logs -f job/${JOB_NAME}"
echo "Remove:"
echo "  ACTION=delete ${BASH_SOURCE[0]}"

if [ "$FOLLOW_LOGS" = "1" ]; then
  echo
  echo "==> Streaming logs (Ctrl+C to stop following)"
  kubectl -n "$NAMESPACE" logs -f "job/${JOB_NAME}"
fi
