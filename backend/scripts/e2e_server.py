"""Serveur API autonome pour les tests E2E Playwright (multi-plateforme, Windows compris).

Base SQLite neuve, prestataire mock, tâches Celery exécutées en ligne (pas besoin de Redis).
Un compte admin de test est créé : admin-e2e@paylinko.app / adminpass123.
Usage : python scripts/e2e_server.py [port]
"""

import os
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

port = int(sys.argv[1]) if len(sys.argv) > 1 else 8010
tmp = Path(tempfile.mkdtemp(prefix="paylinko-e2e-"))
os.environ.update(
    {
        "DATABASE_URL": f"sqlite:///{tmp.as_posix()}/e2e.db",
        "STORAGE_DIR": str(tmp / "storage"),
        "PAYMENT_PROVIDER": "mock",
        "CELERY_EAGER": "true",
        "RATE_LIMIT_ENABLED": "false",
        "MOCK_DEPOSIT_DELAY_SECONDS": os.environ.get("MOCK_DEPOSIT_DELAY_SECONDS", "2"),
        "MOCK_PAYOUT_FAIL": "phone",
        "REDIS_URL": "redis://127.0.0.1:1/0",
        "JWT_SECRET": "e2e-secret",
        "ENVIRONMENT": "test",
        "FRONTEND_URL": os.environ.get("FRONTEND_URL", "http://localhost:5180"),
        "PUBLIC_BASE_URL": f"http://localhost:{port}",
    }
)

import uvicorn  # noqa: E402

import app.models  # noqa: E402,F401  (enregistre les tables)
from app.cli import create_admin  # noqa: E402
from app.db import Base, engine  # noqa: E402

Base.metadata.create_all(engine)
create_admin("admin-e2e@paylinko.app", "adminpass123", "Admin E2E")
try:
    uvicorn.run("app.main:app", host="127.0.0.1", port=port, log_level="warning")
finally:
    engine.dispose()
    shutil.rmtree(tmp, ignore_errors=True)
