import time

from confluent_kafka import Consumer

from Kafka.config import config, topic
from Kafka.avro_deserializer import decode
from Kafka.store import save

consumer = Consumer(config)
consumer.subscribe([topic])

def message_processing():
    try:
        message = consumer.poll(1.0)
        if message is None:
            return

        if message.error():
            print(f"Error: {message.error()}")
            return

        process_message(message)

    except Exception as e:
        print(f"Unexpected error: {e}")
        time.sleep(1)


def process_message(message):
    data = decode(message)
    if data is None:
        return
    if message.key() is None:
        return

    key = message.key().decode("utf-8")
    save(key, data)

def run():
    try:
        while True:
            message_processing()
    finally:
        consumer.close()