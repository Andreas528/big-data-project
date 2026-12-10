#!/usr/bin/env bash
set -euo pipefail

# Sets up Hive external tables over Avro files written to HDFS by Kafka Connect.
# Schemas are resolved from Kafka Schema Registry at table-read time via
# AvroSerDe's avro.schema.url (no schema copy stored in HDFS).
#
# Usage:
#   ./setup-external-tables.sh
#
# Optional overrides:
#   NAMESPACE=bd-gr-03 ./setup-external-tables.sh
#   HS2_POD=hiveserver2-xxxxx ./setup-external-tables.sh
#   NN_POD=namenode-0 ./setup-external-tables.sh
#   HIVE_USER=hive ./setup-external-tables.sh
#   HDFS_URI=hdfs://namenode:9000 ./setup-external-tables.sh
#   SCHEMA_REGISTRY_URL=http://kafka-schema-registry:8081 ./setup-external-tables.sh
#   CURL_POD=deploy/kafka-connect ./setup-external-tables.sh   # pod/deploy with curl (for subject existence checks)

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

NAMESPACE="${NAMESPACE:-$(kubectl config view --minify -o jsonpath='{..namespace}' 2>/dev/null || true)}"
NAMESPACE="${NAMESPACE:-default}"
NN_POD="${NN_POD:-namenode-0}"
HS2_POD="${HS2_POD:-$(kubectl -n "$NAMESPACE" get pod -l app=hiveserver2 -o jsonpath='{.items[0].metadata.name}' 2>/dev/null || true)}"
HIVE_USER="${HIVE_USER:-hive}"
HDFS_URI="${HDFS_URI:-hdfs://namenode:9000}"
DB_NAME="${DB_NAME:-bigdata}"
SCHEMA_REGISTRY_URL="${SCHEMA_REGISTRY_URL:-http://kafka-schema-registry:8081}"
CURL_POD="${CURL_POD:-deploy/kafka-connect}"

command -v kubectl >/dev/null 2>&1 || { echo "Missing required command: kubectl" >&2; exit 1; }
[ -n "$HS2_POD" ] || { echo "Could not find a hiveserver2 pod (label app=hiveserver2) in namespace $NAMESPACE" >&2; exit 1; }

echo "Namespace:          $NAMESPACE"
echo "HiveServer2 pod:    $HS2_POD"
echo "Namenode pod:       $NN_POD"
echo "HDFS URI:           $HDFS_URI"
echo "Schema Registry:    $SCHEMA_REGISTRY_URL"
echo "Curl pod:           $CURL_POD"

beeline_exec() {
  # Pass SQL via stdin + temp file to avoid kubectl exec argument-length limits.
  local sql="$1"
  printf '%s\n' "$sql" | kubectl -n "$NAMESPACE" exec -i "$HS2_POD" -- \
    sh -c "cat > /tmp/hive-setup.sql && HOME=/tmp beeline -u 'jdbc:hive2://localhost:10000/' -n '$HIVE_USER' --silent=true --showHeader=false -f /tmp/hive-setup.sql"
}

subject_exists() {
  local subject="$1"
  kubectl -n "$NAMESPACE" exec "$CURL_POD" -- \
    curl -fsS -o /dev/null "${SCHEMA_REGISTRY_URL}/subjects/${subject}/versions/latest/schema" 2>/dev/null
}

schema_url() {
  # Raw Avro schema JSON endpoint (not the Confluent-wrapped /schema registry response).
  local subject="$1"
  echo "${SCHEMA_REGISTRY_URL}/subjects/${subject}/versions/latest/schema"
}

add_partitions() {
  # levels=1: /root/YYYY (partitioned by year; older nested month/day files are
  #           still read because the table location is recursive)
  # levels=3: /root/YYYY/MM/dd (partitioned by year, month, day)
  local table="$1" hdfs_root="$2" levels="${3:-3}"   # hdfs_root like /crime
  echo "Discovering partitions for ${table} under ${hdfs_root} ..."
  local pattern="^${hdfs_root}/[0-9]{4}$"
  if [ "$levels" = "3" ]; then
    pattern="^${hdfs_root}/[0-9]{4}/[0-9]{2}/[0-9]{2}$"
  fi
  local parts
  parts="$(
    kubectl -n "$NAMESPACE" exec "$NN_POD" -- hdfs dfs -ls -R "$hdfs_root" 2>/dev/null \
      | awk '/^d/ {print $NF}' \
      | grep -E "$pattern" || true
  )"

  if [ -z "$parts" ]; then
    echo "No partitions found for ${table} (path may be empty yet)."
    return 0
  fi

  local sql="USE ${DB_NAME};"
  while IFS= read -r p; do
    [ -n "$p" ] || continue
    if [ "$levels" = "3" ]; then
      local year month day
      year="$(basename "$(dirname "$(dirname "$p")")")"
      month="$(basename "$(dirname "$p")")"
      day="$(basename "$p")"
      sql+=" ALTER TABLE ${table} ADD IF NOT EXISTS PARTITION (year='${year}',month='${month}',day='${day}') LOCATION '${HDFS_URI}${p}';"
    else
      sql+=" ALTER TABLE ${table} ADD IF NOT EXISTS PARTITION (year='$(basename "$p")') LOCATION '${HDFS_URI}${p}';"
    fi
  done <<< "$parts"

  beeline_exec "$sql"
  echo "Partitions added for ${table}."
}

echo
echo "==> Checking required schemas in Schema Registry"
subject_exists "crime-value"   || { echo "Missing subject crime-value in Schema Registry" >&2; exit 1; }
subject_exists "historical-weather-value" || { echo "Missing subject historical-weather-value in Schema Registry" >&2; exit 1; }
echo "Found crime-value and historical-weather-value."

HAS_PROCESSED=0
if subject_exists "processed-value"; then
  echo "Found processed-value."
  HAS_PROCESSED=1
else
  echo "processed-value not found; skipping processed table."
fi

echo
echo "==> Creating database/tables in Hive (schemas read from Schema Registry URL)"
CRIME_SCHEMA_URL="$(schema_url crime-value)"
WEATHER_SCHEMA_URL="$(schema_url historical-weather-value)"

beeline_exec "
CREATE DATABASE IF NOT EXISTS ${DB_NAME}
LOCATION '${HDFS_URI}/user/hive/warehouse/${DB_NAME}.db';
USE ${DB_NAME};

-- Safety net for nested dirs; tables are also explicitly partitioned below.
SET hive.mapred.supports.subdirectories=TRUE;
SET mapred.input.dir.recursive=TRUE;

DROP TABLE IF EXISTS crime;
CREATE EXTERNAL TABLE crime (
  latitude float,
  longitude float,
  \`date\` string,
  \`timestamp\` string,
  level_of_offense string,
  precinct int,
  borough string
)
PARTITIONED BY (\`year\` string)
STORED AS AVRO
LOCATION '${HDFS_URI}/crime'
TBLPROPERTIES (
  'avro.schema.url'='${CRIME_SCHEMA_URL}'
);

-- Legacy table from before the rename to historical_weather (metadata only).
DROP TABLE IF EXISTS weather;
DROP TABLE IF EXISTS historical_weather;
CREATE EXTERNAL TABLE historical_weather (
  latitude float,
  longitude float,
  borough string,
  timezone string,
  \`date\` string,
  \`timestamp\` string,
  temperature float,
  humidity int,
  precipitation float,
  wind_gusts float,
  rain float,
  snowfall float,
  wind_speed float,
  visibility int
)
PARTITIONED BY (\`year\` string)
STORED AS AVRO
LOCATION '${HDFS_URI}/historical-weather'
TBLPROPERTIES (
  'avro.schema.url'='${WEATHER_SCHEMA_URL}'
);
"

if [ "${HAS_PROCESSED}" = "1" ]; then
  PROCESSED_SCHEMA_URL="$(schema_url processed-value)"
  echo
  echo "==> Creating processed table (schema found in registry)"
  # Processed schema is not known ahead of time; let AvroSerDe derive columns from schema.
  beeline_exec "
USE ${DB_NAME};
DROP TABLE IF EXISTS processed;
CREATE EXTERNAL TABLE processed
PARTITIONED BY (\`year\` string, \`month\` string, \`day\` string)
STORED AS AVRO
LOCATION '${HDFS_URI}/processed'
TBLPROPERTIES (
  'avro.schema.url'='${PROCESSED_SCHEMA_URL}'
);
"
  add_partitions "processed" "/processed"
fi

echo
echo "==> Adding partitions discovered in HDFS"
add_partitions "crime" "/crime" 1
add_partitions "historical_weather" "/historical-weather" 1

echo
echo "==> Done"
echo "Webserver JDBC URL: jdbc:hive2://hiveserver2:10000/${DB_NAME}"
echo "Schema source: ${SCHEMA_REGISTRY_URL} (AvroSerDe avro.schema.url)"
echo "Example:"
echo "  SELECT * FROM ${DB_NAME}.historical_weather WHERE year='2026' LIMIT 10;"
echo "  SELECT * FROM ${DB_NAME}.crime WHERE year='2026' LIMIT 10;"
