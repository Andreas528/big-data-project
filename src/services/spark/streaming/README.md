# Spark streaming: crime predictions from live weather

`weather_kafka_avro_stream.py` runs all the time:

1. picks up every new message on the `live-weather` Kafka topic,
2. predicts crimes per precinct, hour and offense level with the model in HDFS,
3. publishes the result to the `processed` topic, following
   `src/schemas/avro/crime_prediction.json`.

In the output, `usual` is the historical average for the same precinct, offense
level, weekday, season and hour of day, so it can be compared with `predicted`.
`main.py` calculates it; `main.py --baseline-only` does so without retraining.

## Run on the Kubernetes cluster

Build and push the image from the repository root, then start the stream:

```bash
docker buildx build --platform linux/amd64 -f src/services/spark/Dockerfile \
  -t docker.io/ekjaer/crime-spark:1.0.10 --push .
kubectl apply -f src/services/spark/weather-stream.yaml
```

`deploy.sh` in this folder only ships the script itself, without the `data/`
module and Python packages it now needs, so it no longer works for this job.

Before the first run:

- Suspend the `predict` cronjob. It sends another format to `processed`.
- `processed-value` in Schema Registry holds that older format, and the new one is
  not backward compatible. Registration is refused until it is removed or its
  compatibility is set to `NONE`.

## Configuration

| Variable | Default | Description |
|---|---|---|
| `KAFKA_BOOTSTRAP_SERVERS` | `kafka:9092` | Kafka brokers (in-cluster default) |
| `KAFKA_TOPIC` | `live-weather` | Topic to subscribe to |
| `OUTPUT_TOPIC` | `processed` | Topic the predictions are sent to |
| `KAFKA_SCHEMA_REGISTRY_URL` | `http://kafka-schema-registry:8081` | Schema Registry (in-cluster default) |
| `KAFKA_STARTING_OFFSETS` | `latest` | First run only; later runs resume from the checkpoint |
| `CHECKPOINT_PATH` | `hdfs://namenode:9000/data/checkpoints/weather-stream` | Where the stream remembers its position |
| `PREDICTION_SCHEMA_PATH` | `src/schemas/avro/crime_prediction.json` | Output schema (set in the Dockerfile) |
| `WEATHER_AVRO_SCHEMA_FILE` | unset | Local `.avsc` fallback if no subject exists |

## Notes

- Confluent Avro values are `[magic byte][4-byte schema id][Avro payload]`. The
  client strips the first 5 bytes with a binary-safe `substring`, then decodes
  with `from_avro`.
- If a message fails, the stream stops and Kubernetes restarts it. The message is
  then retried from the checkpoint, so a prediction can be sent twice.
