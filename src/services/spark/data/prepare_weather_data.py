from pyspark.sql import functions as F


def normalize_borough(column):
    """'STATEN_ISLAND' (weather) and 'Staten Island' -> 'STATEN ISLAND', so crime and weather join."""
    return F.upper(F.regexp_replace(column.cast("string"), "_", " "))


def prepare_weather_data(weather):
    weather_hourly = (
        weather
        .withColumn("borough", normalize_borough(F.col("borough")))
        .withColumn("hour", F.date_trunc("hour", F.to_timestamp("timestamp")))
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
