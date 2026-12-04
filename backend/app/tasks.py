"""Tâches de fond Celery : versements, relances, emails, simulateur de webhooks, réconciliation."""

import uuid
from datetime import timedelta

import httpx
from sqlalchemy import select

from app.config import get_settings
from app.db import SessionLocal
from app.emails import send_email
from app.logging_utils import get_logger
from app.models import Order, OrderStatus, Payment, Payout, PayoutStatus, Product
from app.money import to_major_str
from app.payments.base import ProviderError
from app.payments.factory import get_provider
from app.services import payouts as payout_service
from app.worker import celery_app

log = get_logger(__name__)


def safe_dispatch(task, *args, countdown: int | None = None) -> bool:
    """Programme une tâche sans jamais faire échouer la requête si le broker est indisponible.
    Les tâches perdues sont rattrapées par la réconciliation périodique."""
    try:
        task.apply_async(args=list(args), countdown=countdown)
        return True
    except Exception as e:  # noqa: BLE001 — broker injoignable, etc.
        if get_settings().celery_eager:
            raise
        log.error("Tâche %s non programmée (broker indisponible ?) : %s", task.name, e)
        return False


def _after(action: str | None, payout_id: str, attempts: int) -> None:
    if action == "retry":
        safe_dispatch(process_payout_task, payout_id, countdown=payout_service.backoff_seconds(attempts))
    elif action == "check":
        safe_dispatch(check_payout_status, payout_id, countdown=15)


@celery_app.task(name="app.tasks.process_payout")
def process_payout_task(payout_id: str) -> None:
    with SessionLocal() as db:
        action = payout_service.process_payout(db, uuid.UUID(payout_id))
        attempts = db.get(Payout, uuid.UUID(payout_id)).attempts if action else 0
    _after(action, payout_id, attempts)


@celery_app.task(name="app.tasks.check_payout_status")
def check_payout_status(payout_id: str) -> None:
    with SessionLocal() as db:
        payout = db.get(Payout, uuid.UUID(payout_id))
        if payout is None or payout.status != PayoutStatus.PROCESSING or not payout.provider_ref:
            return
        try:
            result = get_provider().get_payout_status(payout.provider_ref)
        except ProviderError as e:
            log.warning("Statut de versement indisponible : %s", e)
            check_payout_status.apply_async(args=[payout_id], countdown=30)
            return
        action = payout_service.apply_payout_result(db, payout.provider_ref, result)
        attempts = db.get(Payout, payout.id).attempts
    _after(action, payout_id, attempts)


def enqueue_payout_for_order(order_id: str) -> None:
    with SessionLocal() as db:
        payout = db.scalar(select(Payout).where(Payout.order_id == uuid.UUID(order_id)))
        if payout and payout.status == PayoutStatus.PROCESSING:
            safe_dispatch(process_payout_task, str(payout.id))


@celery_app.task(name="app.tasks.release_kyc_payouts")
def release_kyc_payouts(seller_id: str) -> None:
    with SessionLocal() as db:
        ids = payout_service.release_pending_kyc(db, uuid.UUID(seller_id))
    for pid in ids:
        safe_dispatch(process_payout_task, str(pid))


@celery_app.task(name="app.tasks.send_download_email")
def send_download_email(order_id: str) -> None:
    from app.services.orders import current_token

    s = get_settings()
    with SessionLocal() as db:
        order = db.get(Order, uuid.UUID(order_id))
        if order is None or order.status != OrderStatus.SUCCESS:
            return
        product = db.get(Product, order.product_id)
        token = current_token(db, order)
        amount = f"{to_major_str(order.amount, order.currency)} {order.currency}"
        link = f"{s.public_base_url}/api/download/{token.token}" if token else ""
        receipt = f"{s.frontend_url}/commande/{order.id}"
        body = (
            f"Bonjour {order.customer_name},\n\n"
            f"Merci pour votre achat de « {product.name} » ({amount}).\n\n"
            f"Téléchargez votre fichier ici (lien valable {s.download_token_hours} h) :\n{link}\n\n"
            f"Votre reçu : {receipt}\n"
            f"Référence : {str(order.id)[:8].upper()}\n\n"
            "— PayLinko"
        )
        send_email(order.customer_email, f"Votre achat : {product.name}", body)


@celery_app.task(name="app.tasks.mock_deliver_deposit_webhook")
def mock_deliver_deposit_webhook(provider_ref: str, tries: int = 0) -> None:
    """Simulateur : quand l'issue simulée est connue, l'agrégateur « appelle » notre webhook."""
    from app.payments.mock import MockProvider

    result = MockProvider().get_deposit_status(provider_ref)
    if result.status == "pending":
        if tries < 20:
            mock_deliver_deposit_webhook.apply_async(args=[provider_ref, tries + 1], countdown=2)
        return
    body, headers = MockProvider.build_webhook("deposit", provider_ref, result.status, result.failure_reason)
    s = get_settings()
    base = s.internal_base_url or s.public_base_url
    try:
        httpx.post(f"{base}/api/payments/webhook", content=body, headers=headers, timeout=10)
    except httpx.HTTPError as e:
        log.warning("Webhook simulé non délivré : %s", e)


@celery_app.task(name="app.tasks.reconcile_pending_payments")
def reconcile_pending_payments() -> int:
    """Filet de sécurité : relit côté serveur le statut des paiements en attente (webhook perdu)."""
    from sqlalchemy import and_, or_

    from app.services.orders import EXPIRED, LATE_CONFIRMATION_WINDOW, now, refresh_from_provider

    count = 0
    with SessionLocal() as db:
        cutoff = now() - timedelta(seconds=20)
        # En attente, ou expirées localement depuis peu (une confirmation tardive reste possible).
        waiting = or_(
            Order.status == OrderStatus.PENDING,
            and_(Order.status == OrderStatus.FAILED, Payment.status == EXPIRED, Order.created_at > now() - LATE_CONFIRMATION_WINDOW),
        )
        orders = db.scalars(select(Order).join(Payment).where(waiting, Order.created_at < cutoff).order_by(Order.created_at.desc()).limit(200)).all()
        for order in orders:
            refresh_from_provider(db, order, min_interval_seconds=20)
            count += 1
    return count

