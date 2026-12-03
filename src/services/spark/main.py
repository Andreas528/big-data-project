from pyspark.sql import SparkSession

from data.load_data import load_data
from data.prepare_crime_data import prepare_crime_data
from data.prepare_weather_data import prepare_weather_data
from data.create_training_data import (
    create_hours,
    create_training_data
)

def main():

    spark = (
        SparkSession.builder
        .appName("NYC-Crime-Prediction")
        .getOrCreate()
    )

    # Load data
    crimes, weather = load_data(spark)

    # Prepare datasets
    crime_counts = prepare_crime_data(crimes)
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

    # Continue with feature engineering,
    # training and evaluation...

    spark.stop()


if __name__ == "__main__":
    main()