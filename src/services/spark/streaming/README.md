# Spark streaming: live-weather topic setup

`weather_kafka_avro_stream.py` only sets up the connection:

- subscribes to the `live-weather` Kafka topic with Structured Streaming,
- decodes Confluent Avro values using the schema from Schema Registry,
- exposes the decoded records as a DataFrame via `read_weather_stream(spark)`.

It performs no data processing. The MLlib job will consume that DataFrame when it
is ready; replace the temporary console sink in `main()` with the MLlib code.

## Run on the Kubernetes cluster

The Spark master service is `spark-master-svc:7077`. From a pod with `spark-submit`
and access to the cluster services:

```bash
cd src/services/spark/streaming

spark-submit \
  --master spark://spark-master-svc:7077 \
  --packages org.apache.spark:spark-sql-kafka-0-10_2.12:3.5.2,org.apache.spark:spark-avro_2.12:3.5.2 \
  weather_kafka_avro_stream.py
```

Quick interactive check:

```bash
kubectl run spark-client --rm -it \
  --image bitnamilegacy/spark:3.5.2-debian-12-r1 \
  --serviceaccount spark -- bash
```

Then copy `weather_kafka_avro_stream.py` into the pod and run the `spark-submit`
command above.

For a long-running deployment, put that command in a Kubernetes Job using the
same Spark image and service account.

## Run locally against port-forwarded services

```bash
kubectl port-forward svc/kafka 9092:9092
kubectl port-forward svc/kafka-schema-registry 8081:8081
```

```bash
KAFKA_BOOTSTRAP_SERVERS=localhost:9092 \
KAFKA_SCHEMA_REGISTRY_URL=http://localhost:8081 \
KAFKA_STARTING_OFFSETS=earliest \
spark-submit \
  --packages org.apache.spark:spark-sql-kafka-0-10_2.12:3.5.2,org.apache.spark:spark-avro_2.12:3.5.2 \
  weather_kafka_avro_stream.py
```

## Configuration

| Variable | Default | Description |
|---|---|---|
| `KAFKA_BOOTSTRAP_SERVERS` | `kafka:9092` | Kafka brokers (in-cluster default) |
| `KAFKA_TOPIC` | `live-weather` | Topic to subscribe to |
| `KAFKA_SCHEMA_REGISTRY_URL` | `http://kafka-schema-registry:8081` | Schema Registry (in-cluster default) |
| `KAFKA_STARTING_OFFSETS` | `latest` | `earliest` reads existing messages on a fresh run |
| `WEATHER_AVRO_SCHEMA_FILE` | unset | Local `.avsc` fallback if no subject exists |

If the `live-weather-value` subject is not registered yet, use the schema file from
the repo:

```bash
WEATHER_AVRO_SCHEMA_FILE=../../schemas/avro/weather_ingestion.json \
spark-submit \
  --master spark://spark-master-svc:7077 \
  --packages org.apache.spark:spark-sql-kafka-0-10_2.12:3.5.2,org.apache.spark:spark-avro_2.12:3.5.2 \
  weather_kafka_avro_stream.py
```

## Notes

- Confluent Avro values are `[magic byte][4-byte schema id][Avro payload]`. The
  client strips the first 5 bytes with a binary-safe `substring`, then decodes
  with `from_avro`.
- The topic currently has no messages, so the console will stay empty until a
  weather producer starts writing to `live-weather`.
- No checkpoint is configured yet. Add one when the MLlib job needs state or
  restart-safe processing.
