import openmeteo_requests
import os

import pandas as pd
import requests_cache
from pandas import DataFrame, Series
from retry_requests import retry

from confluent_kafka import Producer
from confluent_kafka.serialization import SerializationContext, MessageField
from confluent_kafka.schema_registry import SchemaRegistryClient
from confluent_kafka.schema_registry.avro import AvroSerializer


# KAFKA
TOPIC = os.getenv("TOPIC", "live-weather")
KAFKA_SERVER = os.getenv("KAFKA_SERVER", "localhost:9092")

# SCHEMA REGISTRY
SCHEMA_REGISTRY_URL = os.getenv(
    "SCHEMA_REGISTRY_URL",
    "http://localhost:8081"
)

SCHEMA_PATH = os.getenv(
    "SCHEMA_PATH",
    "../../schemas/avro/live_weather_ingestion.json"
)

# LOAD AVRO SCHEMA
with open(SCHEMA_PATH, "r", encoding="utf-8") as schema_file:
    SCHEMA_STR = schema_file.read()

# INITIALIZE SCHEMA REGISTRY CLIENT
schema_registry_client = SchemaRegistryClient({
    "url": SCHEMA_REGISTRY_URL
})

# INITIALIZE AVRO SERIALIZER
avro_serializer = AvroSerializer(
    schema_registry_client=schema_registry_client,
    schema_str=SCHEMA_STR
)

# INITIALIZE KAFKA PRODUCER
producer = Producer({
    "bootstrap.servers": KAFKA_SERVER
})


# Setup the Open-Meteo API client with cache and retry on error
cache_session = requests_cache.CachedSession('.cache', expire_after=3600)
retry_session = retry(cache_session, retries=5, backoff_factor=0.2)
openmeteo = openmeteo_requests.Client(session=retry_session)

# Make sure all required weather variables are listed here
# The order of variables in hourly or daily is important to assign them correctly below
url = "https://api.open-meteo.com/v1/forecast"
params = {
    "latitude": [40.7834, 40.6501, 40.5623, 40.6815, 40.8499],
    "longitude": [-73.9663, -73.9496, -74.1399, -73.8365, -73.8664],
    "hourly": ["temperature_2m", "relative_humidity_2m", "precipitation_probability", "rain", "snowfall",
               "wind_speed_10m", "wind_gusts_10m", "visibility"],
    "timezone": "auto",
    "forecast_days": 3,
}

borough_mapping = {
    (40.7834, -73.9663): "MANHATTAN",
    (40.6501, -73.9496): "BROOKLYN",
    (40.5623, -74.1399): "STATEN_ISLAND",
    (40.6815, -73.8365): "QUEENS",
    (40.8499, -73.8664): "BRONX"
}

def ingest_weather() -> DataFrame | Series:
    print("Retrieving weather data...")
    responses = openmeteo.weather_api(url, params=params)

    borough_weather_list = []

    # Process 5 locations
    for response in responses:
        print(
            f"\nCoordinates: {abs(response.Latitude())}°{'S' if response.Latitude() < 0 else 'N'} {abs(response.Longitude())}°{'W' if response.Longitude() < 0 else 'E'}")
        print(f"Elevation: {response.Elevation()} m asl")
        print(f"Timezone: {response.Timezone()}{response.TimezoneAbbreviation()}")
        print(f"Timezone difference to GMT+0: {response.UtcOffsetSeconds()}s")

        # There is a problem with mapping the coordinates for the boroughs as openmeteo finds the closest forecast location
        # We therefore assign the API-response a borough based on the closest location
        closest_coordinate = min(
            borough_mapping,
            key=lambda coord: (
                    (coord[0] - response.Latitude()) ** 2
                    + (coord[1] - response.Longitude()) ** 2
            )
        )
        closest_borough = borough_mapping[closest_coordinate]
        print(f"Borough: {closest_borough}")

        # Process hourly data. The order of variables needs to be the same as requested.
        hourly = response.Hourly()
        hourly_temperature_2m = hourly.Variables(0).ValuesAsNumpy()
        hourly_relative_humidity_2m = hourly.Variables(1).ValuesAsNumpy()
        hourly_precipitation_probability = hourly.Variables(2).ValuesAsNumpy()
        hourly_rain = hourly.Variables(3).ValuesAsNumpy()
        hourly_snowfall = hourly.Variables(4).ValuesAsNumpy()
        hourly_wind_speed_10m = hourly.Variables(5).ValuesAsNumpy()
        hourly_wind_gusts_10m = hourly.Variables(6).ValuesAsNumpy()
        hourly_visibility = hourly.Variables(7).ValuesAsNumpy()

        timezone = response.Timezone().decode()

        hourly_data = {
            "borough": closest_borough,
            "latitude": response.Latitude(),
            "longitude": response.Longitude(),
            "timezone": timezone,
            "date": pd.date_range(
                start=pd.to_datetime(hourly.Time(), unit="s", utc=True),
                end=pd.to_datetime(hourly.TimeEnd(), unit="s", utc=True),
                freq=pd.Timedelta(seconds=hourly.Interval()),
                inclusive="left"
            ).tz_convert(timezone),
                    "temperature": hourly_temperature_2m,
                    "humidity": hourly_relative_humidity_2m,
                    "precipitation": hourly_precipitation_probability,
                    "rain": hourly_rain,
                    "snowfall": hourly_snowfall,
                    "wind_speed": hourly_wind_speed_10m,
                    "wind_gusts": hourly_wind_gusts_10m,
                    "visibility": hourly_visibility}

        hourly_dataframe = pd.DataFrame(data=hourly_data)
        print("\nHourly data\n", hourly_dataframe)

        list.append(borough_weather_list, hourly_dataframe)

    # Merge the responses together
    borough_merged = pd.concat(
        borough_weather_list,
        ignore_index=True
    )
    return borough_merged

def delivery_report(err, msg):
    """Called once for each produced message."""
    if err is not None:
        print(f"Message delivery failed: {err}")


def send_weather(data: DataFrame) -> None:
    print("Sending weather...")

    # Convert Pandas DataFrame to a list of dictionaries
    records = data.to_dict(orient="records")

    # Prepare all records
    for record in records:
        # Convert Pandas Timestamp to string
        timestamp = record["date"]
        record["date"] = timestamp.date().isoformat()
        record["timestamp"] = timestamp.isoformat()

        # Convert numeric values to native Python types
        record["latitude"] = float(record["latitude"])
        record["longitude"] = float(record["longitude"])
        record["temperature"] = float(record["temperature"])
        record["humidity"] = int(record["humidity"])
        record["precipitation"] = float(record["precipitation"])
        record["wind_gusts"] = float(record["wind_gusts"])
        record["rain"] = float(record["rain"])
        record["snowfall"] = float(record["snowfall"])
        record["wind_speed"] = float(record["wind_speed"])
        record["visibility"] = int(record["visibility"])

    # Serialize the ENTIRE list into one Avro message
    avro_message = avro_serializer(
        records,
        SerializationContext(TOPIC, MessageField.VALUE)
    )

    # Produce only ONE Kafka message
    producer.produce(
        topic=TOPIC,
        value=avro_message,
        on_delivery=delivery_report
    )

    # Ensure message is delivered
    remaining = producer.flush(timeout=120)

    if remaining > 0:
        raise RuntimeError(
            f"{remaining} messages were not delivered before timeout."
        )

    print(f"Successfully sent {len(records)} records in one message.")

if __name__ == "__main__":
    try:
        borough_weather = ingest_weather()
        if borough_weather is not None:
            send_weather(borough_weather)

    except Exception as error:
        print(f"Weather ingestion failed: {error}")
        raise