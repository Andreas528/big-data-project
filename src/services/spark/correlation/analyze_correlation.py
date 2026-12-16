"""One-off analysis: how strongly are weather and crime correlated?

Prints a table with hourly and daily correlations, using crime counts per borough:
  - raw:      only differences in size between the boroughs are removed
  - adjusted: compared with what is normal for that borough, month, weekday (and hour),
              so the daily rhythm and the seasons don't look like a weather effect
"""
import sys
from pathlib import Path

from pyspark.ml.feature import VectorAssembler
from pyspark.ml.stat import Correlation
from pyspark.sql import SparkSession, Window
from pyspark.sql import functions as F

# spark-submit only puts this file's own folder on the path; data/ is one level up
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from data.prepare_crime_data import prepare_crime_data  # noqa: E402
from data.prepare_weather_data import prepare_weather_data  # noqa: E402

# Same period as the training data in main.py
START = "2026-01-01 00:00:00"
END = "2026-09-29 23:00:00"

WEATHER = ["temperature", "humidity", "precipitation", "wind_speed", "wind_gusts", "visibility"]
COLUMNS = ["crime_count"] + WEATHER


def read_avro(spark, path):
    return spark.read.format("avro").option("recursiveFileLookup", "true").load(path)


def create_hourly(crime_counts, weather_hourly):
    """One row per borough and hour. Hours without crimes count as 0."""
    crimes = crime_counts.groupBy("borough", "hour").agg(F.sum("crime_count").alias("crime_count"))

    return (
        weather_hourly
        .where(F.col("hour").between(F.to_timestamp(F.lit(START)), F.to_timestamp(F.lit(END))))
        .join(crimes, ["borough", "hour"], "left")
        .fillna({"crime_count": 0})
        .dropna(subset=WEATHER)
        .withColumn("date", F.to_date("hour"))
        .withColumn("month", F.month("hour"))
        .withColumn("day_of_week", F.dayofweek("hour"))
        .withColumn("hour_of_day", F.hour("hour"))
    )


def create_daily(hourly):
    """One row per borough and day."""
    return hourly.groupBy("borough", "date", "month", "day_of_week").agg(
        F.sum("crime_count").alias("crime_count"),
        F.avg("temperature").alias("temperature"),
        F.avg("humidity").alias("humidity"),
        F.sum("precipitation").alias("precipitation"),
        F.avg("wind_speed").alias("wind_speed"),
        F.max("wind_gusts").alias("wind_gusts"),
        F.avg("visibility").alias("visibility"),
    )


def subtract_normal(df, groups):
    """Replace each value with its difference from the average of its group."""
    normal = Window.partitionBy(*groups)
    return df.select(*[(F.col(c) - F.avg(c).over(normal)).alias(c) for c in COLUMNS])


def crime_correlations(df, method):
    """Correlation between crime_count and each weather column, in the order of WEATHER."""
    matrix = Correlation.corr(df, "features", method).head()[0].toArray()
    return [float(value) for value in matrix[0][1:]]


def main():
    spark = (
        SparkSession.builder
        .appName("NYC-Crime-Weather-Correlation")
        .config("spark.sql.session.timeZone", "America/New_York")
        .getOrCreate()
    )

    crime_counts = prepare_crime_data(read_avro(spark, "hdfs:///crime/"))
    weather_hourly = prepare_weather_data(read_avro(spark, "hdfs:///historical-weather/"))

    hourly = create_hourly(crime_counts, weather_hourly).cache()
    daily = create_daily(hourly).cache()

    temperatures = (
        hourly.groupBy("hour_of_day").agg(F.avg("temperature").alias("t")).orderBy("hour_of_day").collect()
    )
    warmest = max(temperatures, key=lambda row: row["t"])["hour_of_day"]

    variants = [
        ("hourly raw", hourly, ["borough"]),
        ("hourly adjusted", hourly, ["borough", "month", "day_of_week", "hour_of_day"]),
        ("daily raw", daily, ["borough"]),
        ("daily adjusted", daily, ["borough", "month", "day_of_week"]),
    ]
    assembler = VectorAssembler(inputCols=COLUMNS, outputCol="features")

    lines = []
    for name, df, groups in variants:
        features = assembler.transform(subtract_normal(df, groups)).select("features").cache()
        rows = features.count()
        for method in ["pearson", "spearman"]:
            values = "".join(f"{value:>15.3f}" for value in crime_correlations(features, method))
            lines.append(f"{name:<17}{method:<10}{rows:>7}{values}")
        features.unpersist()

    print("\n=== CORRELATION WITH CRIME COUNT ===")
    print(f"Warmest hour of the day on average: {warmest}:00 (expected 14-16)")
    print(f"{'data':<17}{'method':<10}{'rows':>7}" + "".join(f"{c:>15}" for c in WEATHER))
    print("\n".join(lines))
    print("=== END ===\n")

    spark.stop()


if __name__ == "__main__":
    main()
