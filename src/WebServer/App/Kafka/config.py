import os

config = {
    'bootstrap.servers': os.getenv('KAFKA_BOOTSTRAP_SERVERS', 'localhost:9092'),
    'group.id': os.getenv('KAFKA_GROUP_ID', 'webserver'),
    'auto.offset.reset': 'earliest',
}

schema_registry_url = os.getenv('SCHEMA_REGISTRY_URL', 'http://localhost:8081')
topic = os.getenv('KAFKA_TOPIC', 'placeholder-topic')

report_manager_url = os.getenv('REPORT_MANAGER_URL', 'http://localhost:8090')
topic = os.getenv('KAFKA_TOPIC', 'processed')