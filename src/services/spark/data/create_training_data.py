from pyspark.sql import Window
from pyspark.sql import functions as F


def create_hours(spark, start, end):

    return spark.range(1).select(
        F.explode(
            F.sequence(
                F.to_timestamp(F.lit(start)),
                F.to_timestamp(F.lit(end)),
                F.expr("INTERVAL 1 HOUR")
            )
        ).alias("hour")
    )


def precinct_boroughs(crimes):
    """One row per precinct, with the borough most of its crimes are recorded in.

    Some precincts have a few crimes in another borough, or with an unknown one.
    """
    most_common = Window.partitionBy("precinct").orderBy(F.col("crimes").desc())

    return (
        crimes
        .where(F.col("precinct").isNotNull() & (F.col("borough") != "UNKNOWN"))
        .groupBy("precinct", "borough")
        .agg(F.sum("crime_count").alias("crimes"))
        .withColumn("rank", F.row_number().over(most_common))
        .where(F.col("rank") == 1)
        .select("precinct", "borough")
    )


def create_training_data(spark, crimes, weather, hours):

    precincts = precinct_boroughs(crimes)

    # Take the offense levels from the data, so the spelling always matches
    offense_levels = (
        crimes
        .select("offense_level")
        .where(F.col("offense_level").isNotNull())
        .distinct()
    )

    complete_grid = (
        precincts
        .crossJoin(hours)
        .crossJoin(offense_levels)
    )

    # All of a precinct's crimes, whatever borough they were recorded in
    precinct_crimes = (
        crimes
        .groupBy("precinct", "hour", "offense_level")
        .agg(F.sum("crime_count").alias("crime_count"))
    )

    training_data = (
        complete_grid
        .join(weather, ["borough", "hour"], "left")
        .join(
            precinct_crimes,
            ["precinct", "hour", "offense_level"],
            "left"
        )
        .fillna({"crime_count": 0})
    )

    # Calendar columns the model uses (see features/feature_engineering.py)
    training_data = (
        training_data
        .withColumn("hour_of_day", F.hour("hour"))
        .withColumn("day_of_week", F.dayofweek("hour"))
        .withColumn("month", F.month("hour"))
    )

    return training_data
