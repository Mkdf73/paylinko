"""Tâches Celery. Complétées au fil des phases."""

from app.worker import celery_app


@celery_app.task(name="app.tasks.ping")
def ping() -> str:
    return "pong"
