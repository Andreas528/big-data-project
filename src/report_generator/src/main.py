import os
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import FastAPI, HTTPException
from fastapi.responses import Response
from fpdf import FPDF
from pyhive import hive

HIVE_HOST = os.getenv("HIVE_HOST", "localhost")
HIVE_PORT = int(os.getenv("HIVE_PORT", "10000"))
HIVE_USER = os.getenv("HIVE_USER", "hive")
HIVE_DATABASE = os.getenv("HIVE_DATABASE", "default")
NEW_YORK = ZoneInfo("America/New_York")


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

# Totals per borough per day.
BOROUGH_SQL = """
SELECT forecast_date, borough, SUM(predicted) AS predicted, SUM(usual) AS usual
FROM predictions
WHERE forecast_date BETWEEN %(start)s AND %(end)s
GROUP BY forecast_date, borough
"""

# The five areas furthest above usual. usual >= 5 skips tiny areas, where
# 2 crimes instead of 1 would count as +100%.
TOP_SQL = """
SELECT forecast_date, borough, precinct, predicted, usual,
       predicted / usual - 1 AS pct_change
FROM predictions
WHERE forecast_date BETWEEN %(start)s AND %(end)s AND usual >= 5
ORDER BY pct_change DESC
LIMIT 5
"""

app = FastAPI()

def fetch(cursor, sql, params):
    cursor.execute(sql, params)
    columns = [c[0].split(".")[-1] for c in cursor.description]  # Hive may say "p.forecast_date"
    return [dict(zip(columns, row)) for row in cursor.fetchall()]


def to_date(value):
    return date.fromisoformat(str(value)[:10])


def pct_change(predicted, usual):
    return round(predicted / usual - 1, 3) if usual else None


def percent(change):
    return "–" if change is None else f"{change * 100:+.0f}%"


def day_label(d, today):
    if d == today:
        return "Today"
    if d == today + timedelta(days=1):
        return "Tomorrow"
    return d.strftime("%A")


def weather_type(code):
    """WMO weather code (as from Open-Meteo) to a short label."""
    if code is None:
        return "Unknown"
    for highest, label in [(0, "Clear"), (2, "Partly cloudy"), (3, "Overcast"), (48, "Fog"),
                           (57, "Drizzle"), (67, "Rain"), (77, "Snow"), (82, "Rain showers"),
                           (86, "Snow showers"), (99, "Thunderstorm")]:
        if code <= highest:
            return label
    return "Unknown"


def build_summary(days, boroughs):
    """The hard-coded rules: busiest day above +2%, top two boroughs above +3% per day."""
    lines = []
    busiest = max(days, key=lambda d: d["change"] or 0)
    if (busiest["change"] or 0) > 0.02:
        lines.append(f"{busiest['label']} looks busiest: {busiest['change'] * 100:.0f}% more crimes than usual citywide.")
    else:
        lines.append("No day is clearly above usual citywide.")

    for day in days:
        when = day["label"] if day["label"] in ("Today", "Tomorrow") else f"On {day['label']}"
        risers = sorted(
            (b for b in boroughs if b["date"] == day["date"] and (b["change"] or 0) > 0.03),
            key=lambda b: b["change"],
            reverse=True,
        )[:2]
        if risers:
            names = " and ".join(f"{b['borough']} ({percent(b['change'])})" for b in risers)
            lines.append(f"{when}, {names} {'are' if len(risers) > 1 else 'is'} furthest above usual.")
        else:
            lines.append(f"{when}, no borough is clearly above its usual level.")
    return lines


def build_report():
    today = datetime.now(NEW_YORK).date()
    params = {"start": today.isoformat(), "end": (today + timedelta(days=2)).isoformat()}

    try:
        conn = hive.connect(host=HIVE_HOST, port=HIVE_PORT, username=HIVE_USER, database=HIVE_DATABASE)
        try:
            cursor = conn.cursor()
            city_rows = fetch(cursor, CITY_SQL, params)
            borough_rows = fetch(cursor, BOROUGH_SQL, params)
            top_rows = fetch(cursor, TOP_SQL, params)
        finally:
            conn.close()
    except Exception as e:
        raise HTTPException(status_code=503, detail=f"Hive query failed: {e}")

    if not city_rows:
        raise HTTPException(status_code=503, detail="No predictions for the next three days")

    days = []
    for r in city_rows:
        d = to_date(r["forecast_date"])
        days.append({
            "date": d.isoformat(),
            "label": day_label(d, today),
            "weather": weather_type(r["weather_code"]) if r["weather_code"] is not None else ("Rain" if (r["precipitation"] or 0) >= 1 else "Dry"),
            "tempMin": r["temp_min"],
            "tempMax": r["temp_max"],
            "precipitation": r["precipitation"],
            "expected": round(r["predicted"]),
            "usual": round(r["usual"]),
            "change": pct_change(r["predicted"], r["usual"]),
        })

    boroughs = [
        {"date": to_date(r["forecast_date"]).isoformat(), "borough": r["borough"].title(),
         "change": pct_change(r["predicted"], r["usual"])}
        for r in borough_rows
    ]

    by_borough = {}
    for b in boroughs:
        by_borough.setdefault(b["borough"], {})[b["date"]] = b["change"]

    top = []
    for r in top_rows:
        d = to_date(r["forecast_date"])
        top.append({
            "date": d.isoformat(),
            "label": day_label(d, today),
            "borough": r["borough"].title(),
            "precinct": r["precinct"],
            "expected": round(r["predicted"]),
            "usual": round(r["usual"]),
            "change": pct_change(r["predicted"], r["usual"]),
        })

    return {
        "generatedAt": datetime.now(NEW_YORK).isoformat(timespec="seconds"),
        "summary": build_summary(days, boroughs),
        "days": days,
        "boroughs": [{"borough": name, "changes": changes} for name, changes in sorted(by_borough.items())],
        "furthestAboveUsual": top,
    }


@app.get("/api/report")
def report():
    return build_report()


def heading(pdf, text):
    pdf.ln(4)
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 8, text, new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", size=10)


def table(pdf, rows):
    """The first row is the header."""
    with pdf.table(text_align="LEFT") as t:
        for row in rows:
            cells = t.row()
            for value in row:
                cells.cell(str(value).replace("–", "-"))  # the PDF's built-in font has no "–"


@app.get("/api/report.pdf")
def report_pdf():
    data = build_report()
    days = data["days"]

    pdf = FPDF()
    pdf.add_page()
    pdf.set_font("Helvetica", "B", 16)
    pdf.cell(0, 10, "NYC crime forecast", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", size=9)
    pdf.cell(0, 5, f"Generated {data['generatedAt']}", new_x="LMARGIN", new_y="NEXT")

    heading(pdf, "Summary")
    for line in data["summary"]:
        pdf.multi_cell(0, 6, f"- {line}", new_x="LMARGIN", new_y="NEXT")

    heading(pdf, "Citywide, day by day")
    table(pdf, [["Day", "Weather", "Temperature", "Precipitation", "Expected", "Usual", "Change"]] + [
        [d["label"], d["weather"], f"{d['tempMin']:.0f} to {d['tempMax']:.0f} °C",
         f"{d['precipitation'] or 0:.1f} mm", d["expected"], d["usual"], percent(d["change"])]
        for d in days
    ])

    heading(pdf, "Change from usual per borough")
    table(pdf, [["Borough"] + [d["label"] for d in days]] + [
        [b["borough"]] + [percent(b["changes"].get(d["date"])) for d in days]
        for b in data["boroughs"]
    ])

    heading(pdf, "Predictions furthest above usual")
    table(pdf, [["Day", "Precinct", "Borough", "Expected", "Usual", "Change"]] + [
        [t["label"], t["precinct"], t["borough"], t["expected"], t["usual"], percent(t["change"])]
        for t in data["furthestAboveUsual"]
    ])

    return Response(
        bytes(pdf.output()),
        media_type="application/pdf",
        headers={"Content-Disposition": 'inline; filename="crime-report.pdf"'},
    )