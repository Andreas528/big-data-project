import os

from pyhive import hive

HIVE_HOST = os.getenv("HIVE_HOST", "localhost")
HIVE_PORT = int(os.getenv("HIVE_PORT", "10000"))
HIVE_USER = os.getenv("HIVE_USER", "hive")
HIVE_DATABASE = os.getenv("HIVE_DATABASE", "default")

CITY_SQL = """
SELECT p.forecast_date AS forecast_date,
       SUM(p.predicted) AS predicted,
       SUM(p.usual) AS usual,
       MAX(w.weather_code) AS weather_code,
       MAX(w.temp_min) AS temp_min,
       MAX(w.temp_max) AS temp_max,
       MAX(w.precipitation) AS precipitation
FROM predictions p
JOIN weather_forecast w ON p.forecast_date = w.forecast_date
WHERE p.forecast_date BETWEEN %(start)s AND %(end)s
GROUP BY p.forecast_date
ORDER BY forecast_date
"""

BOROUGH_SQL = """
SELECT forecast_date, borough, SUM(predicted) AS predicted, SUM(usual) AS usual
FROM predictions
WHERE forecast_date BETWEEN %(start)s AND %(end)s
GROUP BY forecast_date, borough
"""


TOP_SQL = """
SELECT forecast_date, borough, precinct, predicted, usual,
       predicted / usual - 1 AS pct_change
FROM predictions
WHERE forecast_date BETWEEN %(start)s AND %(end)s AND usual >= 5
ORDER BY pct_change DESC
LIMIT 5
"""


def fetch(cursor, sql, params):
    cursor.execute(sql, params)
    columns = [c[0].split(".")[-1] for c in cursor.description]
    return [dict(zip(columns, row)) for row in cursor.fetchall()]


def load_rows(start, end):
    params = {"start": start.isoformat(), "end": end.isoformat()}
    conn = hive.connect(host=HIVE_HOST, port=HIVE_PORT, username=HIVE_USER, database=HIVE_DATABASE)
    try:
        cursor = conn.cursor()
        city_rows = fetch(cursor, CITY_SQL, params)
        borough_rows = fetch(cursor, BOROUGH_SQL, params)
        top_rows = fetch(cursor, TOP_SQL, params)
    finally:
        conn.close()
    return city_rows, borough_rows, top_rows