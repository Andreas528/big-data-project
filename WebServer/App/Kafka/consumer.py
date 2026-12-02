import time

from confluent_kafka import Consumer
from config import config, topic
from avro_deserializer import decode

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
    print(decode(message))

def run():
    try:
        while True:
            message_processing()
    finally:
        consumer.close()

if __name__ == "__main__":
    run()