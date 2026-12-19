import logging
import os
import uuid
from datetime import datetime, timedelta, timezone

from pyhive import hive

log = logging.getLogger(__name__)

HIVE_HOST = os.getenv("HIVE_HOST", "localhost")
HIVE_PORT = int(os.getenv("HIVE_PORT", "10000"))
HIVE_USER = os.getenv("HIVE_USER", "hive")
HIVE_DATABASE = os.getenv("HIVE_DATABASE", "default")

# Kafka Connect writes the files in date folders (/processed/2026/12/10/...), so read subfolders too
HIVE_SETTINGS = {
    "mapreduce.input.fileinputformat.input.dir.recursive": "true",
    "hive.mapred.supports.subdirectories": "true",
}

# Where Kafka Connect writes the crime_prediction files: one folder per UTC day
# (/processed/YYYY/MM/dd), one file per forecast, every 15 minutes.
PROCESSED_DIR = os.getenv("PROCESSED_DIR", "hdfs://namenode:9000/processed")

# The three report queries all start from the newest forecast. Finding it in the
# crime_prediction table means scanning every forecast ever written, and each
# query did that twice. Instead load_rows() finds it once, in the newest date
# folders only, and caches it in the Thrift server for the three queries.
NEWEST_FROM_RECENT = """
SELECT r.days
FROM {view} r
JOIN (SELECT MAX(generated_at) AS g FROM {view}) m ON r.generated_at = m.g"""

# Fallback when the recent folders hold nothing (e.g. the stream was down for days).
NEWEST_FROM_TABLE = """
SELECT c.days
FROM crime_prediction c
JOIN (SELECT MAX(generated_at) AS g FROM crime_prediction) m ON c.generated_at = m.g"""

NEWEST = """
newest AS (SELECT days FROM {newest})"""

# One row per day, borough and precinct: the 24 hours and the offense levels added up.
PREDICTIONS = """
p AS (
    SELECT CAST(dy.`date` AS STRING) AS forecast_date,
           regexp_replace(bo.borough, '_', ' ') AS borough,
           pr.precinct AS precinct,
           SUM(ol.predicted) AS predicted,
           SUM(ol.usual) AS usual
    FROM newest
    LATERAL VIEW explode(newest.days) d AS dy
    LATERAL VIEW explode(dy.hours) h AS hr
    LATERAL VIEW explode(hr.boroughs) b AS bo
    LATERAL VIEW explode(bo.precincts) pp AS pr
    LATERAL VIEW explode(pr.offense_levels) o AS ol
    WHERE bo.borough <> 'UNKNOWN'
    GROUP BY CAST(dy.`date` AS STRING), regexp_replace(bo.borough, '_', ' '), pr.precinct
)"""

# One row per day: lowest/highest temperature, rain per borough averaged over the city.
# weather_code 71 = "Snow" in report.py; NULL makes report.py pick "Rain" or "Dry".
WEATHER = """
wb AS (
    SELECT CAST(dy.`date` AS STRING) AS forecast_date,
           bo.borough AS borough,
           MIN(bo.weather.temperature) AS temp_min,
           MAX(bo.weather.temperature) AS temp_max,
           SUM(bo.weather.precipitation) AS precipitation,
           SUM(bo.weather.snowfall) AS snowfall
    FROM newest
    LATERAL VIEW explode(newest.days) d AS dy
    LATERAL VIEW explode(dy.hours) h AS hr
    LATERAL VIEW explode(hr.boroughs) b AS bo
    WHERE bo.borough <> 'UNKNOWN'
    GROUP BY CAST(dy.`date` AS STRING), bo.borough
),
w AS (
    SELECT forecast_date,
           MIN(temp_min) AS temp_min,
           MAX(temp_max) AS temp_max,
           AVG(precipitation) AS precipitation,
           CASE WHEN MAX(snowfall) > 0 THEN 71 END AS weather_code
    FROM wb
    GROUP BY forecast_date
)"""

CITY_SQL = "WITH" + NEWEST + "," + PREDICTIONS + "," + WEATHER + """
SELECT p.forecast_date AS forecast_date,
       SUM(p.predicted) AS predicted,
       SUM(p.usual) AS usual,
       MAX(w.weather_code) AS weather_code,
       MAX(w.temp_min) AS temp_min,
       MAX(w.temp_max) AS temp_max,
       MAX(w.precipitation) AS precipitation
FROM p
JOIN w ON p.forecast_date = w.forecast_date
WHERE p.forecast_date BETWEEN %(start)s AND %(end)s
GROUP BY p.forecast_date
ORDER BY forecast_date
"""

BOROUGH_SQL = "WITH" + NEWEST + "," + PREDICTIONS + """
SELECT forecast_date, borough, SUM(predicted) AS predicted, SUM(usual) AS usual
FROM p
WHERE forecast_date BETWEEN %(start)s AND %(end)s
GROUP BY forecast_date, borough
"""

TOP_SQL = "WITH" + NEWEST + "," + PREDICTIONS + """
SELECT forecast_date, borough, precinct, predicted, usual,
       predicted / usual - 1 AS pct_change
FROM p
WHERE forecast_date BETWEEN %(start)s AND %(end)s AND usual >= 5
ORDER BY pct_change DESC
LIMIT 5
"""


def fetch(cursor, sql, params):
    cursor.execute(sql, params)
    columns = [c[0].split(".")[-1] for c in cursor.description]
    return [dict(zip(columns, row)) for row in cursor.fetchall()]


def recent_folders(now=None):
    """Today's and yesterday's date folders (UTC, like the sink's), as one HDFS glob."""
    now = now or datetime.now(timezone.utc)
    days = [(now - timedelta(days=n)).strftime("%Y/%m/%d") for n in (0, 1)]
    return f"{PROCESSED_DIR}/{{{','.join(days)}}}"


def cache_newest(cursor, name):
    """Cache the newest forecast as table `name`; True if it was found in the recent folders."""
    view = f"{name}_recent"
    try:
        cursor.execute(f"CREATE OR REPLACE TEMPORARY VIEW {view} "
                       f"USING avro OPTIONS (path '{recent_folders()}')")
        cursor.execute(f"CACHE TABLE {name} AS " + NEWEST_FROM_RECENT.format(view=view))
        cursor.execute(f"SELECT COUNT(*) FROM {name}")
        if cursor.fetchone()[0] > 0:
            return True
        cursor.execute(f"UNCACHE TABLE IF EXISTS {name}")
    except Exception as e:  # no recent folders, or no Avro support in the Thrift server
        log.warning("Reading the recent forecasts failed, using the whole table: %s", e)
    cursor.execute(f"CACHE TABLE {name} AS " + NEWEST_FROM_TABLE)
    return False


def load_rows(start, end):
    params = {"start": start.isoformat(), "end": end.isoformat()}
    conn = hive.connect(host=HIVE_HOST, port=HIVE_PORT, username=HIVE_USER,
                        database=HIVE_DATABASE, configuration=HIVE_SETTINGS)
    # Unique per call: cached tables are shared by every session in the Thrift server
    name = f"newest_{uuid.uuid4().hex[:12]}"
    try:
        cursor = conn.cursor()
        cache_newest(cursor, name)
        city_rows, borough_rows, top_rows = (
            fetch(cursor, sql.replace("{newest}", name), params)
            for sql in (CITY_SQL, BOROUGH_SQL, TOP_SQL)
        )
    finally:
        try:
            conn.cursor().execute(f"UNCACHE TABLE IF EXISTS {name}")
        finally:
            conn.close()
    return city_rows, borough_rows, top_rows