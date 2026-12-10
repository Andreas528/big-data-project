# HDFS Sink Connectors — year and date paths

Two connectors write records from Kafka into HDFS:

| Connector | Config | Topics | Folder layout |
|---|---|---|---|
| `hdfs-sink-date-paths` | `hdfs-sink-date-paths.json` | `crime`, `historical-weather` | `/<topic>/YYYY` |
| `hdfs-sink-processed` | `hdfs-sink-processed.json` | `processed` | `/<topic>/YYYY/MM/dd` |

Crime and weather only get a year folder because the Spark job reads
everything with `recursiveFileLookup` and never prunes by folder. `processed`
keeps daily folders. A connector has a single `path.format`, hence two connectors.

Only `historical-weather` is stored. `live-weather` is not written to HDFS:
the Spark predict job reads it directly from Kafka and publishes its results to
`processed`, which is stored.

Output layout:

```text
/crime/2026/crime+0+0000000000+0000000999.avro
/historical-weather/2026/historical-weather+0+0000000000+0000000999.avro
/processed/2026/08/20/processed+0+0000000000+0000000099.avro
```

## Files

| File | Purpose |
|---|---|
| `hdfs-sink-date-paths.json` | Crime and historical weather connector (year folders) |
| `hdfs-sink-processed.json` | Processed connector (daily folders) |
| `deploy.sh` | Creates or updates both connectors through the REST API |

## Prerequisites

- `kubectl` is pointed at the cluster and namespace containing Kafka Connect.
- The Kafka Connect deployment is running (`kafka-connect` by default).
- HDFS, Schema Registry, and Kafka are running.
- The `crime`, `historical-weather`, and `processed` topics exist.
- The historical weather producer writes to `historical-weather`.
- Every record in `crime` and `historical-weather` has a top-level `date`
  field as a string, for example `2026-08-20`.
- `curl` and `python3` are available locally.

## Deploy

```bash
cd src/services/kafka/kafka-connector-config
./deploy.sh
```

The script:

1. Starts a port-forward to the Connect REST API and retries until it responds.
2. For each config file: creates the connector if it does not exist, or updates
   it if it already exists.
3. Prints each connector's status.

No custom JAR or Connect restart is required, because the topics already have the
exact names that should appear as the top-level HDFS directories.

### Overrides

```bash
NAMESPACE=bd-gr-03 ./deploy.sh
CONNECT_DEPLOYMENT=kafka-connect ./deploy.sh
CONFIG_FILES="hdfs-sink-processed.json" ./deploy.sh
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
hdfs dfs -fs hdfs://namenode:9000 -ls -R /historical-weather
hdfs dfs -fs hdfs://namenode:9000 -ls -R /crime
hdfs dfs -fs hdfs://namenode:9000 -ls -R /processed
```

While testing, set `"flush.size": "1"` in the config so files appear
immediately. The defaults are `1000` (crime/historical-weather) and `100`
(processed), plus a flush every 5 minutes (crime/historical-weather) or every
minute (processed) via `rotate.schedule.interval.ms`.

## How the paths are chosen

- Crime and weather: `timestamp.extractor=RecordField` and `timestamp.field=date`
  read the date from the Avro record.
- Processed: `timestamp.extractor=Record` uses the Kafka message timestamp, which
  the Spark stream sets to the prediction's `generated_at`. The field itself can't
  be used, because Connect doesn't support `timestamp-micros`. Folder dates are UTC.
- `path.format=YYYY` (crime/historical-weather) creates one folder per year;
  `path.format=YYYY/MM/dd` (processed) creates daily folders.
  `partition.duration.ms=86400000` is kept on both.
- `partitioner.class=TimeBasedPartitioner` uses the topic name as the first path
  segment.
- `topics.dir=/` places that segment directly at the HDFS root. Because the
  topics are named `crime`, `historical-weather`, and `processed`, the result is:

  | Topic | Output directory |
  |---|---|
  | `crime` | `/crime/YYYY` |
  | `historical-weather` | `/historical-weather/YYYY` |
  | `processed` | `/processed/YYYY/MM/dd` |

`topics.dir` and the generated topic segment join into `///crime/...`, which
Hadoop normalizes to `/crime/...`.

## Notes and limitations

- The connector writes one file per Kafka partition per flush. Create `historical-weather`
  with one partition if you want a single file per flush interval.
- `processed` has its own connector, so it can keep a different layout and
  take its date from the message timestamp.
- Switching an existing deployment: `hdfs-sink-date-paths` keeps its name, so
  its consumer offsets for `crime` carry over. `historical-weather` is new for
  that group, so it is written from the start. Files already under
  `/crime/YYYY/MM/dd` stay where they are and Spark still reads them
  recursively; do not move them while the connector runs. Old `/weather/...`
  folders are no longer read by Spark (it reads `/historical-weather`).
  `hdfs-sink-processed` is a new connector with a new consumer group, so it
  re-reads `processed` from the start: empty `/processed` before the first
  deploy, or accept duplicates there.
- Because `topics.dir=/`, the connector's offset-recovery scan looks for
  committed files under the topic root (`/crime`, `/historical-weather`, `/processed`).
  This matches the actual output location.

## Update or remove

After editing either config, run `./deploy.sh` again; it updates the existing
connectors.

Remove a connector (use `hdfs-sink-processed` for the other one):

```bash
kubectl port-forward svc/kafka-connect 8083
curl -X DELETE http://127.0.0.1:8083/connectors/hdfs-sink-date-paths
```
