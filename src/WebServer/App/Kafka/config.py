import os

config = {
    'bootstrap.servers': os.getenv('KAFKA_BOOTSTRAP_SERVERS', 'localhost:9092'),
    'group.id': os.getenv('KAFKA_GROUP_ID', 'webserver-api'),
    'auto.offset.reset': 'earliest',
    'enable.auto.commit': False,
}

schema_registry_url = os.getenv('SCHEMA_REGISTRY_URL', 'http://localhost:8081')
topic = os.getenv('KAFKA_TOPIC', 'processed')

report_manager_url = os.getenv('REPORT_MANAGER_URL', 'http://report:8000')