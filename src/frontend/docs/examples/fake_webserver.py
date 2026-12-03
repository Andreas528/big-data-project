"""
A tiny stand-in for the real webserver, for testing the frontend in "live" mode
before the real one exists. It serves the example responses in this folder
(forecast.json and correlations.json), with the dates moved so the first
forecast day is today.

It also shows the two endpoints your real webserver must offer. See
docs/INTEGRATION.md, step 2.

Run it from the frontend/ folder:

    pip install fastapi uvicorn
    uvicorn --app-dir docs/examples fake_webserver:app --port 8000 --reload

Then open http://localhost:8000/api/forecast to check that it answers.
"""

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import FastAPI

HERE = Path(__file__).parent

app = FastAPI(title="Fake crime forecast webserver")


def load(name: str) -> dict:
    return json.loads((HERE / name).read_text(encoding="utf-8"))


def now_utc() -> datetime:
    return datetime.now(timezone.utc).replace(microsecond=0)


def iso(dt: datetime) -> str:
    return dt.isoformat().replace("+00:00", "Z")


@app.get("/api/forecast")
def forecast() -> dict:
    data = load("forecast.json")
    # New York is UTC-5 in winter and UTC-4 in summer. -5 h is close enough here.
    today_in_new_york = (now_utc() - timedelta(hours=5)).date()
    for offset, day in enumerate(data["days"]):
        day["date"] = (today_in_new_york + timedelta(days=offset)).isoformat()
    data["generatedAt"] = iso(now_utc())
    if data.get("liveWeather"):
        data["liveWeather"]["observedAt"] = iso(now_utc())
    return data


@app.get("/api/correlations")
def correlations() -> dict:
    return load("correlations.json")
