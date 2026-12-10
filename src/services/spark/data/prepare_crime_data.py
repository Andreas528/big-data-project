from pyspark.sql import functions as F

from data.prepare_weather_data import normalize_borough


def prepare_crime_data(crime):
    crime_counts = (
        crime
        .withColumnRenamed("level_of_offense", "offense_level")
        .withColumn("borough", normalize_borough(F.col("borough")))
        .withColumn("hour", F.date_trunc("hour", F.to_timestamp("timestamp")))
        .groupBy("precinct", "borough", "hour", "offense_level")
        .agg(
            F.count("*").alias("crime_count")
        )
    )
    return crime_counts
