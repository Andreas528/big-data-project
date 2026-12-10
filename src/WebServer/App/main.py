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
        timeout = httpx.Timeout(connect=3, read=110, write=10, pool=5)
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

@app.get("/api/report.pdf")
async def get_report():
    try:
        resp = await app.state.reportMan.get("/api/report.pdf")
        resp.raise_for_status()
    except httpx.TimeoutException:
        raise HTTPException(504, "Report generation timed out")
    except httpx.HTTPStatusError as e:
        # Pass on the report manager's own message, e.g. "No predictions for the next three days"
        try:
            detail = e.response.json()["detail"]
        except (ValueError, KeyError, TypeError):
            detail = e.response.text
        raise HTTPException(e.response.status_code, detail)
    except httpx.RequestError:
        raise HTTPException(503, "Report manager unavailable")

    return Response(
        resp.content,
        media_type="application/pdf",
        headers={"Content-Disposition": 'inline; filename="crime-report.pdf"'},
    )

@app.get("/api/debug")
def debug():
    return {"keys": list(latest.keys())}