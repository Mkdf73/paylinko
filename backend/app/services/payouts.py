"""Commission et versements instantanés.

Cycle de vie d'un versement :
  pending_kyc  -> le vendeur n'a pas de KYC validé ; part automatiquement après validation
  processing   -> envoyé (ou en cours d'envoi / de relance) chez l'agrégateur
  success      -> argent reçu par le vendeur
  failed       -> 1 essai + 3 relances automatiques épuisés ; l'admin peut relancer

Backoff des relances : 30 s, 60 s, 120 s (BASE_BACKOFF × 2^(n-1)).

Anti double versement (recommandations pawaPay) :
  * chaque tentative a son identifiant (UUID v4), enregistré AVANT l'appel à l'agrégateur ;
  * une issue incertaine (réseau, HTTP 5xx) n'est jamais traitée comme un échec : on relit le
    statut avec le MÊME identifiant ; un nouvel identifiant n'est utilisé que si l'agrégateur
    confirme l'échec ou ne connaît pas la tentative (NOT_FOUND).
"""

import uuid
from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.logging_utils import get_logger, mask_phone
from app.models import KycStatus, Order, OrderStatus, Payout, PayoutStatus, User
from app.money import parse_tiers, split_amount, tiered_rate, unit
from app.payments.base import PayoutRequest, ProviderError, ProviderResult, ProviderUncertain
from app.payments.factory import get_provider

log = get_logger(__name__)
BASE_BACKOFF_SECONDS = 30


def now() -> datetime:
    return datetime.now(timezone.utc)


def commission_rate_for(db: Session, seller: User, currency: str) -> Decimal:
    """Taux unique (COMMISSION_RATE). Grille dégressive prévue mais désactivée par défaut."""
    s = get_settings()
    if not s.commission_tiers_enabled:
        return s.commission_rate
    cumulative = db.scalar(
        select(func.coalesce(func.sum(Order.amount), 0)).where(Order.seller_id == seller.id, Order.status == OrderStatus.SUCCESS, Order.currency == currency)
    ) or 0
    return tiered_rate(int(cumulative) // unit(currency), parse_tiers(s.commission_tiers), s.commission_rate)


def create_payout_for_order(db: Session, order: Order) -> Payout:
    existing = db.scalar(select(Payout).where(Payout.order_id == order.id))
    if existing:
        return existing
    seller = db.get(User, order.seller_id)
    split = split_amount(order.amount, order.currency, commission_rate_for(db, seller, order.currency))
    payout = Payout(
        seller_id=seller.id,
        order_id=order.id,
        gross_amount=split.gross,
        commission_amount=split.commission,
        net_amount=split.net,
        commission_rate=str(split.rate),
        currency=order.currency,
        country=seller.country,
        operator=seller.payout_operator or "",
        phone=seller.payout_phone or "",
        status=PayoutStatus.PROCESSING if seller.kyc_status == KycStatus.APPROVED else PayoutStatus.PENDING_KYC,
    )
    db.add(payout)
    db.flush()
    return payout


def _lock(db: Session, payout_id: uuid.UUID) -> Payout | None:
    return db.scalar(select(Payout).where(Payout.id == payout_id).with_for_update())


def process_payout(db: Session, payout_id: uuid.UUID) -> str | None:
    """Envoie le versement. Retourne 'retry', 'check' ou None (terminé / rien à faire)."""
    payout = _lock(db, payout_id)
    if payout is None or payout.status != PayoutStatus.PROCESSING:
        db.commit()
        return None
    seller = db.get(User, payout.seller_id)
    if seller.is_blocked:
        payout.status = PayoutStatus.FAILED
        payout.last_error = "Compte vendeur bloqué"
        db.commit()
        return None
    if seller.currency != payout.currency:
        payout.status = PayoutStatus.FAILED
        payout.last_error = f"Devise du compte vendeur ({seller.currency}) différente de la vente ({payout.currency})"
        db.commit()
        return None
    # On verse toujours sur le compte de réception ACTUEL du vendeur.
    payout.operator, payout.phone, payout.country = seller.payout_operator or "", seller.payout_phone or "", seller.country
    payout.attempts += 1
    payout.provider_ref = str(uuid.uuid4())
    db.commit()  # identifiant de tentative enregistré avant l'appel
    try:
        result = get_provider().create_payout(
            PayoutRequest(
                payout_id=payout.provider_ref,
                amount=payout.net_amount,
                currency=payout.currency,
                country=payout.country,
                operator=payout.operator,
                phone=payout.phone,
                description="Vente PayLinko",
            )
        )
    except ProviderUncertain as e:
        payout.last_error = f"Issue incertaine, vérification en cours : {e}"[:500]
        db.commit()
        log.warning("Versement %s : issue incertaine (%s), statut à vérifier", payout.id, e)
        return "check"
    except ProviderError as e:
        return _record_failure(db, payout, str(e))
    payout.provider_ref = result.provider_ref
    return _apply(db, payout, result)


def apply_payout_result(db: Session, provider_ref: str, result: ProviderResult) -> str | None:
    payout = db.scalar(select(Payout).where(Payout.provider_ref == provider_ref).with_for_update())
    if payout is None or payout.status != PayoutStatus.PROCESSING:
        db.commit()
        return None
    return _apply(db, payout, result)


def _apply(db: Session, payout: Payout, result: ProviderResult) -> str | None:
    if result.status == "success":
        payout.status = PayoutStatus.SUCCESS
        payout.completed_at = now()
        payout.last_error = None
        db.commit()
        log.info("Versement %s réussi : %s %s vers %s", payout.id, payout.net_amount, payout.currency, mask_phone(payout.phone))
        return None
    if result.status == "pending":
        db.commit()
        return "check"
    return _record_failure(db, payout, result.failure_reason or "Versement refusé")


def _record_failure(db: Session, payout: Payout, error: str) -> str | None:
    payout.last_error = error[:500]
    retries_done = payout.attempts - 1
    if retries_done < get_settings().payout_max_retries:
        db.commit()
        log.warning("Versement %s échoué (essai %d) : %s — nouvelle tentative programmée", payout.id, payout.attempts, error)
        return "retry"
    payout.status = PayoutStatus.FAILED
    db.commit()
    log.error("Versement %s définitivement échoué après %d essais : %s", payout.id, payout.attempts, error)
    return None


def backoff_seconds(attempts: int) -> int:
    return BASE_BACKOFF_SECONDS * 2 ** max(0, attempts - 1)


def release_pending_kyc(db: Session, seller_id: uuid.UUID) -> list[uuid.UUID]:
    """Après validation du KYC : les versements en attente partent."""
    payouts = db.scalars(select(Payout).where(Payout.seller_id == seller_id, Payout.status == PayoutStatus.PENDING_KYC)).all()
    for p in payouts:
        p.status = PayoutStatus.PROCESSING
    db.commit()
    return [p.id for p in payouts]


def admin_retry(db: Session, payout: Payout) -> None:
    payout.status = PayoutStatus.PROCESSING
    payout.attempts = 0
    payout.last_error = None
    db.commit()
