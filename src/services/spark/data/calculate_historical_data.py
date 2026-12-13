from pyspark.sql import DataFrame
from pyspark.sql import functions as F


def add_calendar_features(
    df: DataFrame,
    date_col: str = "date"
) -> DataFrame:
    """
    Add weekday, month and season columns to a DataFrame.

    Spark weekday numbering:
        1 = Sunday
        2 = Monday
        ...
        7 = Saturday
    """

    return (
        df
        .withColumn("weekday", F.dayofweek(F.col(date_col)))
        .withColumn("month", F.month(F.col(date_col)))
        .withColumn(
            "season",
            F.when(F.col("month").isin(12, 1, 2), "Winter")
             .when(F.col("month").isin(3, 4, 5), "Spring")
             .when(F.col("month").isin(6, 7, 8), "Summer")
             .otherwise("Autumn")
        )
    )


def create_daily_history(training_data: DataFrame) -> DataFrame:
    """
    Aggregate hourly crime counts into daily crime counts.

    Expected columns:
        precinct
        hour
        offense_level
        crime_count

    Returns one row per precinct, date and offense level.
    """

    daily_history = (
        training_data
        .withColumn("date", F.to_date("hour"))
        .groupBy(
            "precinct",
            "date",
            "offense_level"
        )
        .agg(
            F.sum("crime_count").alias("daily_crime_count")
        )
    )

    return daily_history


def calculate_historical_baseline(
    daily_history: DataFrame
) -> DataFrame:
    """
    Calculate historical crime averages adjusted for weekday and season.

    Groups by:
        precinct
        offense_level
        weekday
        season

    Returns:
        historical_average
        historical_stddev
        historical_days
    """

    # Add weekday and season information
    history_with_calendar = add_calendar_features(daily_history)

    # Calculate historical statistics
    historical_baseline = (
        history_with_calendar
        .groupBy(
            "precinct",
            "offense_level",
            "weekday",
            "season"
        )
        .agg(
            F.avg("daily_crime_count").alias("historical_average"),
            F.stddev("daily_crime_count").alias("historical_stddev"),
            F.count("*").alias("historical_days")
        )
    )

    return historical_baseline


def save_historical_baseline(
    historical_baseline: DataFrame,
    output_path: str
) -> None:
    """
    Save the historical baseline as Avro in HDFS.
    """

    (
        historical_baseline
        .write
        .mode("overwrite")
        .format("avro")
        .save(output_path)
    )


def generate_historical_baseline(
    training_data: DataFrame,
    output_path: str = None
) -> DataFrame:
    """
    Complete baseline calculation workflow.

    1. Aggregate hourly crime counts into daily counts.
    2. Calculate weekday- and season-adjusted averages.
    3. Optionally save the result to HDFS.

    Returns the historical baseline DataFrame.
    """

    daily_history = create_daily_history(training_data)

    historical_baseline = calculate_historical_baseline(
        daily_history
    )

    if output_path:
        save_historical_baseline(
            historical_baseline,
            output_path
        )

    return historical_baseline


def generate_hourly_baseline(
    training_data: DataFrame,
    output_path: str
) -> None:
    """
    Save the usual number of crimes per hour as Avro in HDFS.

    Like the daily baseline, but also split by hour of day (New York time),
    because far more crimes happen in the evening than in the early morning.
    """

    # One row per precinct, hour and offense level (a precinct can appear under several boroughs)
    hourly_history = (
        training_data
        .groupBy("precinct", "hour", "offense_level")
        .agg(F.sum("crime_count").alias("hourly_crime_count"))
        .withColumn("date", F.to_date("hour"))
        .withColumn("hour_of_day", F.hour("hour"))
    )

    hourly_baseline = (
        add_calendar_features(hourly_history)
        .groupBy(
            "precinct",
            "offense_level",
            "weekday",
            "season",
            "hour_of_day"
        )
        .agg(
            F.avg("hourly_crime_count").alias("historical_average")
        )
    )

    save_historical_baseline(hourly_baseline, output_path)
