"""Paiements : création, webhook agrégateur, statut de commande, téléchargement signé."""

import uuid
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.logging_utils import get_logger, mask_phone
from app.models import Order, OrderStatus, Payment, Product, User, WebhookEvent
from app.money import exponent
from app.payments.base import ProviderError
from app.payments.factory import get_provider
from app.ratelimit import rate_limit
from app.schemas import OrderStatusOut, PaymentIn, PaymentOut
from app.services import orders as order_service
from app.services import payouts as payout_service
from app.storage import get_storage

router = APIRouter(tags=["paiements"])
log = get_logger(__name__)


@router.post("/api/payments", response_model=PaymentOut, status_code=201, dependencies=[Depends(rate_limit("payments", 20, 600))])
def create_payment(data: PaymentIn, db: Session = Depends(get_db)):
    order = order_service.create_order_and_deposit(db, data)
    s = get_settings()
    if s.payment_provider == "mock" and not s.celery_eager and order.status == OrderStatus.PENDING:
        from app.tasks import mock_deliver_deposit_webhook, safe_dispatch

        safe_dispatch(mock_deliver_deposit_webhook, order.payment.provider_ref, countdown=max(1, s.mock_deposit_delay_seconds))
    return PaymentOut(order_id=order.id, status=order.status)


@router.post("/api/payments/webhook", include_in_schema=True)
async def payment_webhook(request: Request, db: Session = Depends(get_db)):
    body = await request.body()
    provider = get_provider()
    if not provider.verify_webhook(dict(request.headers), body, str(request.url)):
        log.warning("Webhook rejeté : signature invalide")
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Signature invalide")
    try:
        event = provider.parse_webhook(body)
    except (ValueError, KeyError) as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Contenu de webhook invalide") from e

    # Idempotence : un event_id n'est traité qu'une fois.
    db.add(WebhookEvent(provider=provider.name, event_id=event.event_id, payload=event.raw))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return {"status": "duplicate"}

    # Jamais confiance au contenu seul : on relit le statut côté serveur chez l'agrégateur.
    try:
        if event.kind == "other":
            pass  # remboursements, relevés… : non utilisés, accusé de réception seulement
        elif event.kind == "deposit":
            payment = db.scalar(select(Payment).where(Payment.provider_ref == event.provider_ref))
            if payment is None:
                return {"status": "ignored"}
            result = provider.get_deposit_status(event.provider_ref)
            order_service.apply_deposit_result(db, payment, result)
        else:
            result = provider.get_payout_status(event.provider_ref)
            action = payout_service.apply_payout_result(db, event.provider_ref, result)
            if action:
                from app.models import Payout
                from app.tasks import _after

                p = db.scalar(select(Payout).where(Payout.provider_ref == event.provider_ref))
                _after(action, str(p.id), p.attempts)
    except ProviderError as e:
        # On supprime l'événement pour que la relance de l'agrégateur soit retraitée.
        db.rollback()
        ev = db.scalar(select(WebhookEvent).where(WebhookEvent.event_id == event.event_id))
        if ev:
            db.delete(ev)
            db.commit()
        log.warning("Statut indisponible lors du webhook : %s", e)
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Réessayez plus tard") from e
    ev = db.scalar(select(WebhookEvent).where(WebhookEvent.event_id == event.event_id))
    ev.processed_at = order_service.now()
    db.commit()
    return {"status": "processed"}


@router.get("/api/orders/{order_id}/status", response_model=OrderStatusOut)
def order_status(order_id: uuid.UUID, db: Session = Depends(get_db)):
    """Public mais l'identifiant de commande (UUID v4) est non devinable."""
    order = db.get(Order, order_id)
    if order is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Commande introuvable")
    order_service.refresh_from_provider(db, order)
    product = db.get(Product, order.product_id)
    seller = db.get(User, order.seller_id)
    token = order_service.current_token(db, order) if order.status == OrderStatus.SUCCESS else None
    valid = token is not None and order_service.aware(token.expires_at) > order_service.now()
    return OrderStatusOut(
        order_id=order.id,
        status=order.status,
        failure_reason=order.failure_reason,
        product_name=product.name,
        seller_name=seller.full_name,
        amount=order.amount,
        currency=order.currency,
        currency_exponent=exponent(order.currency),
        customer_name=order.customer_name,
        customer_email=order.customer_email,
        operator=order.operator,
        phone_masked=mask_phone(order.customer_phone),
        created_at=order.created_at,
        paid_at=order.paid_at,
        download_url=f"/api/download/{token.token}" if valid else None,
        download_expires_at=token.expires_at if valid else None,
        file_name=product.file_name if order.status == OrderStatus.SUCCESS else None,
        authorization_url=order_service.authorization_url(order),
    )


@router.post("/api/orders/{order_id}/download-link", response_model=OrderStatusOut)
def renew_download_link(order_id: uuid.UUID, db: Session = Depends(get_db)):
    """Le lien a expiré : on en émet un nouveau (valable 24 h) et on le renvoie par email."""
    order = db.get(Order, order_id)
    if order is None or order.status != OrderStatus.SUCCESS:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Commande introuvable")
    tok = order_service.current_token(db, order)
    if tok is None or order_service.aware(tok.expires_at) <= order_service.now() + timedelta(minutes=5):
        order_service.issue_download_token(db, order)
        db.commit()
        from app.tasks import safe_dispatch, send_download_email

        safe_dispatch(send_download_email, str(order.id))
    return order_status(order_id, db)


@router.get("/api/download/{token}")
def download(token: str, db: Session = Depends(get_db)):
    from app.models import DownloadToken

    tok = db.scalar(select(DownloadToken).where(DownloadToken.token == token))
    if tok is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Lien invalide")
    if order_service.aware(tok.expires_at) <= order_service.now():
        raise HTTPException(status.HTTP_410_GONE, "Ce lien a expiré. Demandez un nouveau lien depuis votre reçu.")
    order = db.get(Order, tok.order_id)
    if order is None or order.status != OrderStatus.SUCCESS:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Paiement non confirmé")
    product = db.get(Product, order.product_id)
    if not product.file_path:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Fichier indisponible")
    path = get_storage().path(product.file_path)
    if not path.is_file():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Fichier indisponible")
    tok.used_count += 1
    db.commit()
    return FileResponse(path, filename=product.file_name or path.name, media_type="application/octet-stream", headers={"Cache-Control": "private, no-store"})
