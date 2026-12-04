"""Commandes et encaissements.

Règle d'or : une commande ne passe en 'success' que si l'agrégateur le confirme
(webhook vérifié + statut relu côté serveur, ou requête de statut côté serveur).
Les transitions sont idempotentes : seul 'pending' peut évoluer, sauf une commande
expirée localement (délai d'attente dépassé) qui peut encore être confirmée par
l'agrégateur : on ne conclut jamais à l'échec d'un paiement qu'il a peut-être encaissé.

L'identifiant de paiement (= id de commande, UUID v4) est enregistré AVANT l'appel à
l'agrégateur, pour toujours pouvoir lui demander le statut (recommandation pawaPay).
"""

import secrets
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.logging_utils import get_logger, mask_phone
from app.models import DownloadToken, Order, OrderStatus, Payment, Product, User
from app.payments.base import DepositRequest, ProviderError, ProviderResult, ProviderUncertain
from app.payments.factory import get_provider
from app.money import unit
from app.phone import is_plausible_msisdn, normalize_msisdn
from app.schemas import PaymentIn
from app.services.catalog import find_country, find_operator

log = get_logger(__name__)
ORDER_EXPIRY = timedelta(minutes=15)
LATE_CONFIRMATION_WINDOW = timedelta(hours=48)
EXPIRED = "expired"  # statut du Payment quand la commande a expiré sans réponse définitive


def now() -> datetime:
    return datetime.now(timezone.utc)


def aware(dt: datetime) -> datetime:
    """SQLite renvoie des dates naïves : on les considère en UTC."""
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def create_order_and_deposit(db: Session, data: PaymentIn) -> Order:
    product = db.scalar(select(Product).where(Product.slug == data.slug))
    if product is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Produit introuvable")
    seller = db.get(User, product.seller_id)
    if not product.is_active or seller.is_blocked or not product.file_path:
        raise HTTPException(status.HTTP_409_CONFLICT, "Ce produit n'est pas disponible à la vente")

    country = find_country(data.country)
    if country is None or country.currency != product.currency:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Paiement impossible depuis ce pays pour un prix en {product.currency}")
    op = find_operator(country, data.operator)
    if op is None or not op.deposits:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Opérateur non disponible dans ce pays")
    msisdn = normalize_msisdn(data.phone, country.prefix)
    if not is_plausible_msisdn(msisdn, country.prefix):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Numéro Mobile Money invalide")
    if (op.min_amount and product.price < op.min_amount) or (op.max_amount and product.price > op.max_amount):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Montant hors des limites de l'opérateur")
    if op.whole_units_only and product.price % unit(product.currency):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Cet opérateur n'accepte pas les centimes : choisissez un autre opérateur")

    order = Order(
        id=uuid.uuid4(),
        product_id=product.id,
        seller_id=seller.id,
        customer_name=data.customer_name.strip(),
        customer_email=data.customer_email.lower(),
        customer_phone=msisdn,
        country=country.code,
        operator=op.code,
        amount=product.price,
        currency=product.currency,
        status=OrderStatus.PENDING,
    )
    provider = get_provider()
    # 1. On enregistre la commande et l'identifiant de paiement AVANT d'appeler l'agrégateur.
    payment = Payment(order_id=order.id, provider=provider.name, provider_ref=str(order.id), status=OrderStatus.PENDING)
    db.add_all([order, payment])
    db.commit()
    log.info("Commande %s créée (%s %s, %s)", order.id, order.amount, order.currency, mask_phone(msisdn))

    request = DepositRequest(
        order_id=str(order.id),
        amount=order.amount,
        currency=order.currency,
        country=order.country,
        operator=order.operator,
        phone=msisdn,
        description=product.name,
        return_url=f"{get_settings().frontend_url.split(',')[0].strip().rstrip('/')}/commande/{order.id}" if op.redirect_auth else None,
    )
    # 2. Appel à l'agrégateur.
    try:
        result = provider.create_deposit(request)
    except ProviderUncertain as e:
        # Issue inconnue : la demande a peut-être été acceptée. On relit le statut avec le même identifiant.
        log.warning("Initiation incertaine pour la commande %s : %s — vérification du statut", order.id, e)
        try:
            result = provider.get_deposit_status(payment.provider_ref)
        except ProviderError as e2:
            log.warning("Statut indisponible pour %s : %s — la commande reste en attente (rapprochement automatique)", order.id, e2)
            return order
    except ProviderError as e:
        # Refus clair (configuration, opérateur fermé…) : la demande n'a pas été acceptée.
        log.warning("Encaissement refusé par %s pour %s : %s", provider.name, mask_phone(msisdn), e)
        order.status = OrderStatus.FAILED
        order.failure_reason = str(e)
        payment.status = OrderStatus.FAILED
        db.commit()
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Le service de paiement est indisponible. Réessayez dans un instant.") from e

    # 3. Résultat de l'initiation (en attente le plus souvent ; refus immédiat possible).
    payment.provider_ref = result.provider_ref
    payment.raw_payload = result.raw
    if result.status == "failed":
        _finalize(db, order, payment, result)
    db.commit()
    db.refresh(order)
    return order


def apply_deposit_result(db: Session, payment: Payment, result: ProviderResult) -> bool:
    """Applique un statut agrégateur. Retourne True si la commande vient de passer en succès."""
    payment = db.scalar(select(Payment).where(Payment.id == payment.id).with_for_update()) or payment
    order = db.get(Order, payment.order_id)
    payment.last_checked_at = now()
    if result.status == "pending":
        if result.authorization_url and order.status == OrderStatus.PENDING:
            payment.raw_payload = {**(payment.raw_payload or {}), "authorizationUrl": result.authorization_url}
        db.commit()
        return False
    late = order.status == OrderStatus.FAILED and payment.status == EXPIRED
    if order.status != OrderStatus.PENDING and not late:
        db.commit()
        return False
    if late:
        if result.status != "success":
            payment.status = result.status  # échec désormais confirmé par l'agrégateur
            db.commit()
            return False
        log.warning("Commande %s confirmée par l'agrégateur après expiration locale : livraison", order.id)
        order.failure_reason = None
    became_success = _finalize(db, order, payment, result)
    db.commit()
    if became_success:
        on_order_paid(order.id)
    return became_success


def _finalize(db: Session, order: Order, payment: Payment, result: ProviderResult) -> bool:
    payment.status = result.status
    payment.raw_payload = result.raw
    order.status = OrderStatus.SUCCESS if result.status == "success" else OrderStatus.FAILED
    if order.status == OrderStatus.SUCCESS:
        order.paid_at = now()
        issue_download_token(db, order)
        from app.services.payouts import create_payout_for_order

        create_payout_for_order(db, order)
        log.info("Paiement confirmé pour la commande %s", order.id)
        return True
    order.failure_reason = result.failure_reason or "Paiement refusé ou annulé"
    log.info("Paiement échoué pour la commande %s : %s", order.id, order.failure_reason)
    return False


def on_order_paid(order_id: uuid.UUID) -> None:
    """Effets après commit : versement immédiat et email de téléchargement (tâches de fond)."""
    from app.tasks import enqueue_payout_for_order, safe_dispatch, send_download_email

    enqueue_payout_for_order(str(order_id))
    safe_dispatch(send_download_email, str(order_id))


def issue_download_token(db: Session, order: Order) -> DownloadToken:
    tok = DownloadToken(order_id=order.id, token=secrets.token_urlsafe(32), expires_at=now() + timedelta(hours=get_settings().download_token_hours))
    db.add(tok)
    db.flush()
    return tok


def current_token(db: Session, order: Order) -> DownloadToken | None:
    return db.scalar(select(DownloadToken).where(DownloadToken.order_id == order.id).order_by(DownloadToken.expires_at.desc()))


def authorization_url(order: Order) -> str | None:
    """URL de confirmation chez l'opérateur (flux par redirection), tant que la commande est en attente."""
    if order.status != OrderStatus.PENDING or order.payment is None:
        return None
    url = (order.payment.raw_payload or {}).get("authorizationUrl")
    return url if isinstance(url, str) and url.startswith("https://") else None


def refresh_from_provider(db: Session, order: Order, min_interval_seconds: int = 3) -> None:
    """Requête de statut côté serveur (filet si le webhook n'arrive pas)."""
    if order.payment is None:
        return
    payment = order.payment
    expired_recently = order.status == OrderStatus.FAILED and payment.status == EXPIRED and now() - aware(order.created_at) < LATE_CONFIRMATION_WINDOW
    if order.status != OrderStatus.PENDING and not expired_recently:
        return
    if expired_recently:
        min_interval_seconds = max(min_interval_seconds, 600)  # vérification espacée (toutes les 10 min)
    if payment.last_checked_at and (now() - aware(payment.last_checked_at)).total_seconds() < min_interval_seconds:
        return
    try:
        result = get_provider().get_deposit_status(payment.provider_ref)
    except ProviderError as e:
        log.warning("Statut indisponible pour %s : %s", payment.provider_ref, e)
        return
    if result.status == "pending" and order.status == OrderStatus.PENDING and now() - aware(order.created_at) > ORDER_EXPIRY:
        # Le client n'a pas confirmé à temps. Ce n'est PAS un échec confirmé : on garde la
        # possibilité d'une confirmation tardive de l'agrégateur (voir apply_deposit_result).
        order.status = OrderStatus.FAILED
        order.failure_reason = "Délai de confirmation dépassé. Si votre compte a été débité, le fichier vous sera envoyé dès la confirmation de l'opérateur."
        payment.status = EXPIRED
        payment.last_checked_at = now()
        db.commit()
        db.refresh(order)
        return
    apply_deposit_result(db, payment, result)
    db.refresh(order)
