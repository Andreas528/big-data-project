import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse

from Kafka.consumer import run
from Kafka.store import get


@asynccontextmanager
async def lifespan(app):
    thread = threading.Thread(target=run, daemon=True)
    thread.start()
    yield
app = FastAPI(lifespan=lifespan)

@app.get("/api/forecast")
def get_forecast():
    forecast = get()
    if forecast is None:
        raise HTTPException(status_code=503, detail="Forecast not available yet")
    return JSONResponse(forecast, headers={"Cache-Control": "no-cache"})

@app.get("/api/debug")
def debug():
    return {"has_forecast": get() is not None}