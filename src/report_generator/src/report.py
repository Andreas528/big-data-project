"""Turns the Hive rows into the report: percent changes, labels and the summary sentences."""
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import HTTPException

from hive_queries import load_rows

NEW_YORK = ZoneInfo("America/New_York")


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
    """The whole report for today and the next two days, as a dict."""
    today = datetime.now(NEW_YORK).date()

    try:
        city_rows, borough_rows, top_rows = load_rows(today, today + timedelta(days=2))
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