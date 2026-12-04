"""Limitation de débit par IP (fenêtre fixe). Redis si disponible, sinon mémoire du processus."""

import time
from collections import defaultdict

from fastapi import HTTPException, Request, status

from app.config import get_settings

_memory: dict[str, list[float]] = defaultdict(list)
_redis_client = None


def _client():
    global _redis_client
    if _redis_client is None:
        try:
            import redis

            r = redis.Redis.from_url(get_settings().redis_url, socket_connect_timeout=0.3, socket_timeout=0.5)
            r.ping()
            _redis_client = r
        except Exception:
            _redis_client = False
    return _redis_client or None


def reset() -> None:
    _memory.clear()


def rate_limit(scope: str, limit: int, window_seconds: int):
    def dependency(request: Request) -> None:
        if not get_settings().rate_limit_enabled:
            return
        ip = request.headers.get("x-forwarded-for", "").split(",")[0].strip() or (request.client.host if request.client else "?")
        key = f"paylinko:rl:{scope}:{ip}:{int(time.time() // window_seconds)}"
        r = _client()
        if r is not None:
            count = r.incr(key)
            if count == 1:
                r.expire(key, window_seconds)
        else:
            now = time.time()
            hits = [t for t in _memory[key] if now - t < window_seconds]
            hits.append(now)
            _memory[key] = hits
            count = len(hits)
        if count > limit:
            raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Trop de tentatives. Réessayez dans un instant.")

    return dependency
