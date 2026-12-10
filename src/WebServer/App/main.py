import threading
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, HTTPException, Response

from Kafka.consumer import run
from Kafka.store import latest
from Kafka.config import report_manager_url



@asynccontextmanager
async def lifespan(app):
    thread = threading.Thread(target=run, daemon=True)
    thread.start()

    app.state.reportMan = httpx.AsyncClient(
        base_url = report_manager_url,
        timeout = httpx.Timeout(connect=3, read=60, write=10, pool=5)
    )
    yield
    await app.state.reportMan.aclose()

app = FastAPI(lifespan=lifespan)

@app.get("/api/forecast")
def get_forecast():
    forecast = latest.get("forecast")
    if forecast is None:
        raise HTTPException(status_code=503, detail="Forecast not available yet")
    return forecast

@app.get("/api/correlation")

@app.get("/api/report")
async def get_report():
    try:
        resp = await app.state.reportMan.get("/report")
        resp.raise_for_status()
    except httpx.TimeoutException:
        raise HTTPException(504, "Report generation timed out")
    except httpx.HTTPError:
        raise HTTPException(502, "Report manager error")
    except httpx.RequestError:
        raise HTTPException(503, "Report manager unavailable")

    return Response(
        resp.content,
        media_type="application/pdf",
        headers={"Content-Disposition":'inline; filename= "{resp.filename}"'},
    )

@app.get("/api/debug")
def debug():
    return {"keys": list(latest.keys())}