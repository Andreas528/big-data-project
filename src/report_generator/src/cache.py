"""Keeps the newest PDF in Redis for 15 minutes (hash "report:pdf" with the fields pdf and created_at)."""
import os
import time

import redis

REDIS_HOST = os.getenv("REDIS_HOST", "redis")
REDIS_PORT = int(os.getenv("REDIS_PORT", "6379"))
CACHE_KEY = "report:pdf"
CACHE_SECONDS = 15 * 60

redis_client = redis.Redis(host=REDIS_HOST, port=REDIS_PORT, socket_connect_timeout=2)


def cached_pdf():
    try:
        saved = redis_client.hgetall(CACHE_KEY)
    except redis.RedisError:
        return None
    if saved and time.time() - float(saved[b"created_at"]) < CACHE_SECONDS:
        return saved[b"pdf"]
    return None


def save_pdf(pdf_bytes):
    try:
        redis_client.hset(CACHE_KEY, mapping={"pdf": pdf_bytes, "created_at": time.time()})
    except redis.RedisError:
        pass  # Redis is down: the user still gets the PDF, it just isn't saved