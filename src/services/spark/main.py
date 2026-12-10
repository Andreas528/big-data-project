import sys

from pyspark.sql import SparkSession, Window
from pyspark.sql import functions as F

from data.prepare_crime_data import prepare_crime_data
from data.prepare_weather_data import prepare_weather_data
from data.create_training_data import (
    create_hours,
    create_training_data
)
from data.calculate_historical_data import (
    generate_historical_baseline,
    generate_hourly_baseline
)
from models.train_model import train_model


def main():

    spark = (
        SparkSession.builder
        .appName("NYC-Crime-Prediction")
        .config("spark.sql.session.timeZone", "America/New_York")
        .getOrCreate()
    )

    # Load data
    weather = (
        spark.read
        .format("avro")
        .option("recursiveFileLookup", "true")
        .load("hdfs:///historical-weather/")
    )

    crime =(
        spark.read
        .format("avro")
        .option("recursiveFileLookup", "true")
        .load("hdfs:///crime/")
    )

    # Prepare datasets
    crime_counts = prepare_crime_data(crime)
    weather_hourly = prepare_weather_data(weather)

    # Save which precinct belongs to which borough (used by the prediction jobs).
    # A few crimes have the wrong borough, so take each precinct's most common one.
    most_common = Window.partitionBy("precinct").orderBy(F.col("crimes").desc())
    (
        crime_counts
        .where(F.col("precinct").isNotNull() & (F.col("borough") != "UNKNOWN"))
        .groupBy("precinct", "borough")
        .agg(F.sum("crime_count").alias("crimes"))
        .withColumn("rank", F.row_number().over(most_common))
        .where(F.col("rank") == 1)
        .select("precinct", "borough")
        .write
        .mode("overwrite")
        .parquet("hdfs:///data/processed/precincts/")
    )

    # Create training dataset
    hours = create_hours(
        spark,
        "2026-01-01 00:00:00",
        "2026-09-29 23:00:00"
    )

    training_data = create_training_data(
        spark,
        crime_counts,
        weather_hourly,
        hours
    )

    historical_baseline = generate_historical_baseline(
        training_data,
        output_path="hdfs:///data/processed/historical_baseline/"
    )

    # Usual crimes per hour (used by streaming/weather_kafka_avro_stream.py)
    generate_hourly_baseline(
        training_data,
        output_path="hdfs:///data/processed/hourly_baseline/"
    )

    # `main.py --baseline-only` recalculates the baselines without retraining
    if "--baseline-only" not in sys.argv:
        train_model(training_data)

    spark.stop()


if __name__ == "__main__":
    main()
