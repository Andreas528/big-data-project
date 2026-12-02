from confluent_kafka.schema_registry import SchemaRegistryClient
from confluent_kafka.schema_registry.avro import AvroDeserializer
from confluent_kafka.serialization import SerializationContext, MessageField
from Kafka.config import schema_registry_url

registry = SchemaRegistryClient({"url": schema_registry_url})
deserializer = AvroDeserializer(registry)

def decode(message):
    if message.value() is None:
        return None
    return deserializer(
        message.value(),
        SerializationContext(message.topic(), MessageField.VALUE)
    )