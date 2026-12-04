"""Application Celery (versements, relances, emails, simulateur de webhooks)."""

from celery import Celery

from app.config import get_settings

settings = get_settings()

celery_app = Celery("paylinko", broker=settings.redis_url, backend=settings.redis_url, include=["app.tasks"])
celery_app.conf.update(
    task_always_eager=settings.celery_eager,
    task_eager_propagates=True,
    task_acks_late=True,
    worker_prefetch_multiplier=1,
    timezone="UTC",
    beat_schedule={
        # Filet de sécurité : vérifie côté serveur les paiements restés en attente (webhook perdu).
        "reconcile-pending-payments": {"task": "app.tasks.reconcile_pending_payments", "schedule": 60.0},
    },
)
