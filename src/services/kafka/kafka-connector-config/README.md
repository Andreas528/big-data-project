# HDFS Sink Connector — date-based paths

This config writes records from these Kafka topics into HDFS:

```text
crime
weather
processed
```

The `weather` topic is expected to contain both the historical and live weather
streams, since they share the same Avro schema.

Output layout:

```text
/crime/2026/05/10/crime+0+0000000000+0000000099.avro
/weather/2026/08/20/weather+0+0000000000+0000000099.avro
/processed/2026/08/20/processed+0+0000000000+0000000099.avro
```

## Files

| File | Purpose |
|---|---|
| `hdfs-sink-date-paths.json` | Connector configuration posted to the Connect REST API |
| `deploy.sh` | Creates or updates the connector through the REST API |

## Prerequisites

- `kubectl` is pointed at the cluster and namespace containing Kafka Connect.
- The Kafka Connect deployment is running (`kafka-connect` by default).
- HDFS, Schema Registry, and Kafka are running.
- The `crime`, `weather`, and `processed` topics exist.
- Both weather producers write to `weather`.
- Every record in `crime`, `weather`, and `processed` has a top-level `date`
  field as a string, for example `2026-08-20`.
- `curl` and `python3` are available locally.

## Deploy

```bash
cd src/services/kafka/kafka-connector-config
./deploy.sh
```

The script:

1. Starts a port-forward to the Connect REST API and retries until it responds.
2. Creates the connector if it does not exist.
3. Updates the existing connector config if it already exists.
4. Prints the connector status.

No custom JAR or Connect restart is required, because the topics already have the
exact names that should appear as the top-level HDFS directories.

### Overrides

```bash
NAMESPACE=bd-gr-03 ./deploy.sh
CONNECT_DEPLOYMENT=kafka-connect ./deploy.sh
CONNECTOR_NAME=hdfs-sink-date-paths ./deploy.sh
LOCAL_PORT=18083 ./deploy.sh
```

## Verify

Connector status:

```bash
kubectl port-forward svc/kafka-connect 8083
curl -s http://127.0.0.1:8083/connectors/hdfs-sink-date-paths/status | python3 -m json.tool
```

HDFS output:

```bash
kubectl run hdfs-cli --rm -it --image apache/hadoop:3 -- bash
```

Inside that pod:

```bash
hdfs dfs -fs hdfs://namenode:9000 -ls -R /weather
hdfs dfs -fs hdfs://namenode:9000 -ls -R /crime
hdfs dfs -fs hdfs://namenode:9000 -ls -R /processed
```

While testing, set `"flush.size": "1"` in `hdfs-sink-date-paths.json` so files
appear immediately. The default in the config is `100`.

## How the paths are chosen

- `timestamp.extractor=RecordField` and `timestamp.field=date` read the date from
  the Avro record.
- `path.format=YYYY/MM/dd` and `partition.duration.ms=86400000` create daily
  folders.
- `partitioner.class=TimeBasedPartitioner` uses the topic name as the first path
  segment.
- `topics.dir=/` places that segment directly at the HDFS root. Because the
  topics are named `crime`, `weather`, and `processed`, the result is:

  | Topic | Output directory |
  |---|---|
  | `crime` | `/crime/YYYY/MM/dd` |
  | `weather` | `/weather/YYYY/MM/dd` |
  | `processed` | `/processed/YYYY/MM/dd` |

`topics.dir` and the generated topic segment join into `///crime/...`, which
Hadoop normalizes to `/crime/...`.

## Notes and limitations

- The connector writes one file per Kafka partition per flush. Create `weather`
  with one partition if you want a single file per flush interval.
- If `processed` does not have a `date` field, remove it from `topics` and give
  it a separate connector.
- Splitting one domain across topics with different names (for example
  `weather-historical` and `weather-live`) would add a topic-named folder or
  file prefix. Producing both streams into `weather` avoids that.
- Because `topics.dir=/`, the connector's offset-recovery scan looks for
  committed files under the topic root (`/crime`, `/weather`, `/processed`).
  This matches the actual output location.

## Update or remove

After editing `hdfs-sink-date-paths.json`, run `./deploy.sh` again; it updates
the existing connector.

Remove the connector:

```bash
kubectl port-forward svc/kafka-connect 8083
curl -X DELETE http://127.0.0.1:8083/connectors/hdfs-sink-date-paths
```
