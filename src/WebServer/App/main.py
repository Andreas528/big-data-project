import threading
from contextlib import asynccontextmanager
from fastapi import FastAPI

from Kafka.consumer import run
from Kafka.store import latest


@asynccontextmanager
async def lifespan(app):
    thread = threading.Thread(target=run, daemon=True)
    thread.start()
    yield

app = FastAPI(lifespan=lifespan)

@app.get("/latest")
def get_latest():
    return latest