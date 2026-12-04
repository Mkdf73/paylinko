"""Pays, devises et opérateurs : viennent de l'agrégateur, mis en cache (Redis, sinon mémoire)."""

import json
import time
from dataclasses import asdict

from app.config import get_settings
from app.logging_utils import get_logger
from app.payments.base import CountryConfig, Operator
from app.payments.factory import get_provider

log = get_logger(__name__)
_memory: dict[str, tuple[float, list[dict]]] = {}
_KEY = "paylinko:catalog:v2"


def _redis():
    try:
        import redis

        r = redis.Redis.from_url(get_settings().redis_url, socket_connect_timeout=0.3, socket_timeout=0.5)
        r.ping()
        return r
    except Exception:
        return None


def _from_dicts(items: list[dict]) -> list[CountryConfig]:
    return [CountryConfig(**{**c, "operators": [Operator(**o) for o in c["operators"]]}) for c in items]


def get_catalog(force: bool = False) -> list[CountryConfig]:
    s = get_settings()
    key = f"{_KEY}:{s.payment_provider}"
    if not force:
        hit = _memory.get(key)
        if hit and hit[0] > time.time():
            return _from_dicts(hit[1])
        r = _redis()
        if r is not None:
            raw = r.get(key)
            if raw:
                items = json.loads(raw)
                _memory[key] = (time.time() + 60, items)
                return _from_dicts(items)
    countries = get_provider().list_countries_and_operators()
    items = [asdict(c) for c in countries]
    _memory[key] = (time.time() + min(60, s.countries_cache_seconds), items)
    r = _redis()
    if r is not None:
        r.setex(key, s.countries_cache_seconds, json.dumps(items))
    log.info("Catalogue pays/opérateurs rafraîchi (%d pays)", len(items))
    return countries


def clear_cache() -> None:
    _memory.clear()


def find_country(code: str) -> CountryConfig | None:
    return next((c for c in get_catalog() if c.code == code.upper()), None)


def find_operator(country: CountryConfig, operator: str) -> Operator | None:
    return next((o for o in country.operators if o.code == operator), None)
