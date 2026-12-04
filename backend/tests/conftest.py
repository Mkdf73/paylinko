"""Configuration des tests.

Base de test : TEST_DATABASE_URL si défini (ex. PostgreSQL), sinon SQLite fichier temporaire.
Les variables sont posées AVANT l'import de l'application.
"""

import os
import tempfile

_tmp = tempfile.mkdtemp(prefix="paylinko-test-")
os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL", f"sqlite:///{_tmp}/test.db")
os.environ["STORAGE_DIR"] = os.path.join(_tmp, "storage")
os.environ["PAYMENT_PROVIDER"] = "mock"
os.environ["CELERY_EAGER"] = "true"
os.environ["RATE_LIMIT_ENABLED"] = "false"
os.environ["MOCK_DEPOSIT_DELAY_SECONDS"] = "0"
os.environ["MOCK_PAYOUT_FAIL"] = "phone"
os.environ["REDIS_URL"] = "redis://127.0.0.1:1/0"  # Redis volontairement injoignable : caches en mémoire
os.environ["JWT_SECRET"] = "test-secret"
os.environ["ENVIRONMENT"] = "test"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db import Base, engine  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture(autouse=True)
def _db():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


SELLER = {
    "full_name": "Awa Diop",
    "email": "awa@example.com",
    "password": "motdepasse123",
    "country": "CMR",
    "payout_operator": "MTN_MOMO_CMR",
    "payout_phone": "690000021",
}


def register(client, **over) -> dict:
    r = client.post("/api/auth/register", json={**SELLER, **over})
    assert r.status_code == 201, r.text
    return r.json()


def auth(tokens: dict) -> dict:
    return {"Authorization": f"Bearer {tokens['access_token']}"}


@pytest.fixture
def seller(client):
    return register(client)
