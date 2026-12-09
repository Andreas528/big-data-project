import openmeteo_requests

import pandas as pd
import requests_cache
from pandas import DataFrame
from retry_requests import retry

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

def ingest_weather() -> dict[str, DataFrame] | None:
    print("Retrieving weather data...")
    responses = openmeteo.weather_api(url, params=params)

    borough_weather_mapping = {}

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
        borough = borough_mapping[closest_coordinate]
        print(f"Borough: {borough}")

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

        hourly_data = {"date": pd.date_range(
            start=pd.to_datetime(hourly.Time(), unit="s", utc=True),
            end=pd.to_datetime(hourly.TimeEnd(), unit="s", utc=True),
            freq=pd.Timedelta(seconds=hourly.Interval()),
            inclusive="left"
        ).tz_convert(response.Timezone().decode()),
                       "temperature_2m": hourly_temperature_2m,
                       "relative_humidity_2m": hourly_relative_humidity_2m,
                       "precipitation_probability": hourly_precipitation_probability,
                       "rain": hourly_rain,
                       "snowfall": hourly_snowfall,
                       "wind_speed_10m": hourly_wind_speed_10m,
                       "wind_gusts_10m": hourly_wind_gusts_10m,
                       "visibility": hourly_visibility}

        hourly_dataframe = pd.DataFrame(data=hourly_data)
        print("\nHourly data\n", hourly_dataframe)

        borough_weather_mapping[borough] = hourly_dataframe
    return borough_weather_mapping

def send_weather(borough: str, data: DataFrame) -> None:
    print(f"Sending weather for {borough}")
    print(data)

if __name__ == "__main__":
    borough_weather = ingest_weather()
    if borough_weather:
        for borough, data in borough_weather.items():
            send_weather(borough, data)