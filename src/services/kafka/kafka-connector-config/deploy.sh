#!/usr/bin/env bash
#
# Create or update the HDFS sink connector that writes Avro records into
# date-based HDFS folders.
#
# Usage:
#   ./deploy.sh
#
# Optional overrides:
#   NAMESPACE=bd-gr-03 ./deploy.sh
#   CONNECT_DEPLOYMENT=kafka-connect ./deploy.sh
#   CONNECTOR_NAME=hdfs-sink-date-paths ./deploy.sh
#   LOCAL_PORT=8083 ./deploy.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

NAMESPACE="${NAMESPACE:-$(kubectl config view --minify -o jsonpath='{..namespace}' 2>/dev/null || true)}"
NAMESPACE="${NAMESPACE:-default}"
CONNECT_DEPLOYMENT="${CONNECT_DEPLOYMENT:-kafka-connect}"
CONNECT_SERVICE="${CONNECT_SERVICE:-kafka-connect}"
CONNECTOR_NAME="${CONNECTOR_NAME:-hdfs-sink-date-paths}"
CONFIG_FILE="${CONFIG_FILE:-${SCRIPT_DIR}/hdfs-sink-date-paths.json}"
LOCAL_PORT="${LOCAL_PORT:-8083}"
REST_TIMEOUT="${REST_TIMEOUT:-120}"

require() {
  command -v "$1" >/dev/null 2>&1 || {
    echo "Missing required command: $1" >&2
    exit 1
  }
}

require kubectl
require curl
require python3

[ -f "$CONFIG_FILE" ] || {
  echo "Connector config not found: $CONFIG_FILE" >&2
  exit 1
}

echo "Namespace:       $NAMESPACE"
echo "Connect deploy:  $CONNECT_DEPLOYMENT"
echo "Connector name:  $CONNECTOR_NAME"
echo "Connector file:  $CONFIG_FILE"

echo
echo "==> Waiting for Kafka Connect REST API"
PF_LOG="$(mktemp)"
TMP_CONFIG="$(mktemp)"
PF_PID=""
CONNECT_URL="http://127.0.0.1:${LOCAL_PORT}"

stop_port_forward() {
  if [ -n "${PF_PID:-}" ]; then
    kill "$PF_PID" >/dev/null 2>&1 || true
    wait "$PF_PID" 2>/dev/null || true
    PF_PID=""
  fi
}

start_port_forward() {
  stop_port_forward
  : >"$PF_LOG"
  kubectl -n "$NAMESPACE" port-forward \
    --pod-running-timeout=60s \
    service/"$CONNECT_SERVICE" "${LOCAL_PORT}:8083" >"$PF_LOG" 2>&1 &
  PF_PID=$!
}

wait_for_connect() {
  local attempt
  local max_attempts="$REST_TIMEOUT"

  for ((attempt = 1; attempt <= max_attempts; attempt++)); do
    # Re-create the forward if the pod restarted or the tunnel died.
    if ! kill -0 "$PF_PID" 2>/dev/null; then
      start_port_forward
    elif curl -fsS --max-time 2 "$CONNECT_URL/" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  return 1
}

cleanup() {
  stop_port_forward
  rm -f "$PF_LOG" "$TMP_CONFIG"
}
trap cleanup EXIT

start_port_forward
if ! wait_for_connect; then
  echo "Could not reach Connect REST API at $CONNECT_URL" >&2
  echo "--- port-forward log ---" >&2
  cat "$PF_LOG" >&2
  exit 1
fi

python3 -c '
import json, sys
with open(sys.argv[1]) as f:
    print(json.dumps(json.load(f)["config"]))
' "$CONFIG_FILE" > "$TMP_CONFIG"

echo
if curl -fsS -o /dev/null "$CONNECT_URL/connectors/$CONNECTOR_NAME" 2>/dev/null; then
  echo "==> Connector already exists; updating config"
  curl -fsS -X PUT \
    "$CONNECT_URL/connectors/$CONNECTOR_NAME/config" \
    -H 'Content-Type: application/json' \
    -d @"$TMP_CONFIG" >/dev/null
else
  echo "==> Creating connector"
  curl -fsS -X POST \
    "$CONNECT_URL/connectors" \
    -H 'Content-Type: application/json' \
    -d @"$CONFIG_FILE" >/dev/null
fi

echo
echo "==> Connector status"
curl -fsS "$CONNECT_URL/connectors/$CONNECTOR_NAME/status" | python3 -m json.tool

echo
echo "Done. Check HDFS with:"
echo "  hdfs dfs -fs hdfs://namenode:9000 -ls -R /weather"
