import threading
from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException

from Kafka.consumer import run
from Kafka.store import latest



@asynccontextmanager
async def lifespan(app):
    thread = threading.Thread(target=run, daemon=True)
    thread.start()
    yield

app = FastAPI(lifespan=lifespan)

@app.get("/api/forecast")
def get_forecast():
    forecast = latest.get("forecast")
    if forecast is None:
        raise HTTPException(status_code=503, detail="Forecast not available yet")
    return forecast

@app.get("/api/correlations")
def get_correlations():
    correlations = latest.get("correlations")
    if correlations is None:
        raise HTTPException(status_code=503, detail="Correlations not available yet")
    return correlations


@app.get("/api/debug")
def debug():
    return {"keys": list(latest.keys())}