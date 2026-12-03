import time, random
from confluent_kafka import Producer
from confluent_kafka.schema_registry import SchemaRegistryClient
from confluent_kafka.schema_registry.avro import AvroSerializer
from confluent_kafka.serialization import SerializationContext, MessageField

TOPIC = "placeholder-topic"
schema_str = """
{
  "type": "record",
  "name": "TestEvent",
  "fields": [
    {"name": "id", "type": "string"},
    {"name": "value", "type": "double"}
  ]
}
"""

registry = SchemaRegistryClient({"url": "http://localhost:8081"})
serializer = AvroSerializer(registry, schema_str)
producer = Producer({"bootstrap.servers": "localhost:9092"})

for i in range(20):
    event = {"id": f"sensor-{i % 3}", "value": random.uniform(0,100)}
    producer.produce(
        topic=TOPIC,
        key=event["id"],
        value=serializer(event, SerializationContext(TOPIC, MessageField.VALUE)),
    )
    producer.poll(0)
    time.sleep(0.5)

producer.flush()
