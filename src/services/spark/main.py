import sys

from pyspark.sql import SparkSession

from data.prepare_crime_data import prepare_crime_data
from data.prepare_weather_data import prepare_weather_data
from data.create_training_data import (
    create_hours,
    create_training_data,
    precinct_boroughs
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
    (
        precinct_boroughs(crime_counts)
        .write
        .mode("overwrite")
        .format("avro")
        .save("hdfs:///data/processed/precincts/")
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
