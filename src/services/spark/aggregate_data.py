from pyspark.sql import functions as F

crime_counts = (
    crimes
    .withColumn("hour", F.date_trunc("hour", F.col("date_time")))
    .groupBy("precinct", "hour")
    .agg(
        F.count("*").alias("crime_count")
    )
)

weather_hourly = (
    weather
    .groupBy("precinct", "hour")
    .agg(
        F.avg("temperature").alias("temperature"),
        F.avg("humidity").alias("humidity"),
        F.sum("precipitation").alias("precipitation"),
        F.avg("wind_speed").alias("wind_speed"),
        F.avg("visibility").alias("visibility"),
        F.max("wind_gusts").alias("wind_gusts")
    )
)

training_data = (
    complete_precinct_hour_grid
    .join(weather_hourly, ["precinct", "hour"], "left")
    .join(crime_counts, ["precinct", "hour"], "left")
    .fillna({"crime_count": 0})
)