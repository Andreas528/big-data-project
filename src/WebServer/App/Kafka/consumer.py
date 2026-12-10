import time

from confluent_kafka import Consumer

from Kafka.config import config, topic
from Kafka.avro_deserializer import decode
from Kafka.store import latest, save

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
    if not isinstance(data, dict) or "generated_at" not in data or "days" not in data:
        return  # not a crime_prediction record (e.g. an old test message on the topic)

    # Keep only the newest crime_prediction record, under the key "forecast".
    current = latest.get("forecast")
    if current is None or data["generated_at"] >= current["generated_at"]:
        save("forecast", data)

def run():
    try:
        while True:
            message_processing()
    finally:
        consumer.close()