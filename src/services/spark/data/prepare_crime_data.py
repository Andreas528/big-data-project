from pyspark.sql import functions as F

def prepare_crime_data(crimes):
    crime_counts = (
        crimes
        .withColumn("hour", F.date_trunc("hour", F.col("date_time")))
        .groupBy("precinct", "borough","hour", "offense_level")
        .agg(
            F.count("*").alias("crime_count")
        )
    )
    return crime_counts
