from pyspark.sql import functions as F

def prepare_weather_data(weather):
    weather_hourly = (
        weather
        .groupBy("borough", "hour")
        .agg(
            F.avg("temperature").alias("temperature"),
            F.avg("humidity").alias("humidity"),
            F.sum("precipitation").alias("precipitation"),
            F.avg("wind_speed").alias("wind_speed"),
            F.avg("visibility").alias("visibility"),
            F.max("wind_gusts").alias("wind_gusts")
        )
    )
    return weather_hourly