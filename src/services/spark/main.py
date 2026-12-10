from pyspark.sql import SparkSession

from data.prepare_crime_data import prepare_crime_data
from data.prepare_weather_data import prepare_weather_data
from data.create_training_data import (
    create_hours,
    create_training_data
)
from data.calculate_historical_data import generate_historical_baseline
from models.train_model import train_model


def main():

    spark = (
        SparkSession.builder
        .appName("NYC-Crime-Prediction")
        .getOrCreate()
    )

    # Load data
    weather = (
        spark.read
        .format("avro")
        .option("recursiveFileLookup", "true")
        .load("hdfs:///weather/")
    )

    crime =(
        spark.read
        .format("avro")
        .option("recursiveFileLookup", "true")
        .load("hdfs:///crime/")
    )
    # Temporary: show what the data looks like (remove when everything works)
    crime.printSchema()
    crime.show(3, truncate=False)
    crime.select("level_of_offense").distinct().show()
    weather.printSchema()
    weather.show(3, truncate=False)
    # Prepare datasets
    crime_counts = prepare_crime_data(crime)
    weather_hourly = prepare_weather_data(weather)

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

    train_model(training_data)

    spark.stop()


if __name__ == "__main__":
    main()