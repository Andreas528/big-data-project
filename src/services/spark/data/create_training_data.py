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


def create_training_data(spark, crimes, weather, hours):

    precincts = crimes.select(
        "precinct", "borough"
    ).distinct()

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

    training_data = (
        complete_grid
        .join(weather, ["borough", "hour"], "left")
        .join(
            crimes,
            ["precinct", "borough", "hour", "offense_level"],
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
