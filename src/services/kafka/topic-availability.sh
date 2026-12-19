#!/usr/bin/env bash
#
# Availability settings for the Kafka topics. Safe to run more than once.
#
# 1. Gives Kafka Connect's internal topics (_connect-configs, _connect-offsets,
#    _connect-status) 3 replicas instead of 1, so losing one broker no longer
#    stops the HDFS sinks. Existing topics keep their replication factor when
#    the Connect settings change, so their partitions are reassigned here.
#    Nothing is deleted, and each partition keeps its current leader.
# 2. Sets min.insync.replicas=2 on the data topics. Producers wait for all
#    in-sync replicas (acks=all, the default in confluent_kafka), so a write is
#    only confirmed once at least 2 brokers have it. Trade-off: with 2 of 3
#    brokers down, writes to these topics are refused instead of being kept on
#    a single broker.
#
# Usage:
#   ./topic-availability.sh
#
# Optional overrides:
#   NAMESPACE=bd-gr-03 ./topic-availability.sh
#   KAFKA_POD=kafka-controller-0 ./topic-availability.sh

set -euo pipefail

NAMESPACE="${NAMESPACE:-$(kubectl config view --minify -o jsonpath='{..namespace}' 2>/dev/null || true)}"
NAMESPACE="${NAMESPACE:-default}"
KAFKA_POD="${KAFKA_POD:-kafka-controller-0}"
BOOTSTRAP="localhost:9092"
BROKERS=(0 1 2)
REPLICATION_FACTOR=3
CONNECT_TOPICS=(_connect-configs _connect-offsets _connect-status)
DATA_TOPICS=(crime historical-weather live-weather processed)

command -v kubectl >/dev/null 2>&1 || { echo "Missing required command: kubectl" >&2; exit 1; }
command -v python3 >/dev/null 2>&1 || { echo "Missing required command: python3" >&2; exit 1; }

kafka() {
  # JMX_PORT is set in the pod; unset it, or the tools try to bind the same port.
  kubectl -n "$NAMESPACE" exec -i "$KAFKA_POD" -c kafka -- \
    bash -c 'unset JMX_PORT; cd /opt/bitnami/kafka/bin; "$@"' _ "$@"
}

echo "Namespace: $NAMESPACE"
echo "Kafka pod: $KAFKA_POD"

echo
echo "==> Raising the replication factor of Kafka Connect's topics to $REPLICATION_FACTOR"
plan="$(
  kafka ./kafka-topics.sh --bootstrap-server "$BOOTSTRAP" --describe --topic "$(IFS="|"; echo "${CONNECT_TOPICS[*]}")" |
    python3 -c '
import json, re, sys
brokers = [int(b) for b in sys.argv[1].split(",")]
rf = int(sys.argv[2])
partitions = []
for line in sys.stdin:
    m = re.search(r"Topic: (\S+)\s+Partition: (\d+)\s+Leader: \S+\s+Replicas: ([\d,]+)", line)
    if not m:
        continue
    topic, partition, replicas = m.group(1), int(m.group(2)), [int(r) for r in m.group(3).split(",")]
    if len(replicas) >= rf:
        continue
    # Keep the current replicas first (the leader stays put), then add the others in turn
    others = [b for b in brokers if b not in replicas]
    start = partition % len(others) if others else 0
    others = others[start:] + others[:start]
    partitions.append({"topic": topic, "partition": partition, "replicas": (replicas + others)[:rf]})
print(json.dumps({"version": 1, "partitions": partitions}) if partitions else "")
' "$(IFS=,; echo "${BROKERS[*]}")" "$REPLICATION_FACTOR"
)"

if [ -z "$plan" ]; then
  echo "Already $REPLICATION_FACTOR replicas; nothing to reassign."
else
  printf '%s\n' "$plan" | kafka sh -c 'cat > /tmp/connect-reassignment.json'
  kafka ./kafka-reassign-partitions.sh --bootstrap-server "$BOOTSTRAP" \
    --reassignment-json-file /tmp/connect-reassignment.json --execute
  echo "Waiting for the new replicas to catch up..."
  for _ in $(seq 1 60); do
    out="$(kafka ./kafka-reassign-partitions.sh --bootstrap-server "$BOOTSTRAP" \
      --reassignment-json-file /tmp/connect-reassignment.json --verify)"
    if ! grep -q "still in progress" <<<"$out"; then
      echo "$out" | tail -n 5
      break
    fi
    sleep 5
  done
fi

echo
echo "==> Setting min.insync.replicas=2 on the data topics"
for topic in "${DATA_TOPICS[@]}"; do
  kafka ./kafka-configs.sh --bootstrap-server "$BOOTSTRAP" \
    --entity-type topics --entity-name "$topic" --alter --add-config min.insync.replicas=2
done

echo
echo "==> Result"
kafka ./kafka-topics.sh --bootstrap-server "$BOOTSTRAP" --describe \
  --topic "$(IFS="|"; echo "${CONNECT_TOPICS[*]}|${DATA_TOPICS[*]}")" |
  grep -E "^Topic:" | sed -E 's/TopicId: \S+\s+//'
