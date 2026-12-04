"""Administration : vue d'ensemble, validation KYC, versements échoués, transactions, comptes vendeurs.

Toutes les routes exigent le rôle admin. Chaque action est journalisée (sans données sensibles).
"""

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import FileResponse
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import current_admin
from app.logging_utils import get_logger, mask_email, mask_phone
from app.models import KycDocument, KycStatus, Order, OrderStatus, Payout, PayoutStatus, Product, Role, User
from app.schemas import (
    AdminKycOut,
    AdminOverview,
    AdminPayoutOut,
    AdminTransactionOut,
    AdminUserOut,
    CurrencyAmount,
    KycDecision,
    KycDocOut,
    Page,
    UserOut,
)
from app.services import payouts as payout_service
from app.storage import get_storage

router = APIRouter(prefix="/api/admin", tags=["admin"])
log = get_logger("paylinko.admin")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _amounts(db: Session, stmt) -> list[CurrencyAmount]:
    return [CurrencyAmount(currency=c, amount=int(a or 0)) for c, a in db.execute(stmt).all() if a]


@router.get("/overview", response_model=AdminOverview)
def overview(admin: User = Depends(current_admin), db: Session = Depends(get_db)):
    today = _now().replace(hour=0, minute=0, second=0, microsecond=0)
    ok = Order.status == OrderStatus.SUCCESS
    vol = select(Order.currency, func.sum(Order.amount)).where(ok).group_by(Order.currency)
    com = select(Payout.currency, func.sum(Payout.commission_amount)).group_by(Payout.currency)
    return AdminOverview(
        volume_today=_amounts(db, vol.where(Order.paid_at >= today)),
        commission_today=_amounts(db, com.join(Order, Order.id == Payout.order_id).where(Order.paid_at >= today)),
        volume_total=_amounts(db, vol),
        commission_total=_amounts(db, com),
        sales_today=int(db.scalar(select(func.count()).select_from(Order).where(ok, Order.paid_at >= today)) or 0),
        active_sellers=int(db.scalar(select(func.count(func.distinct(Order.seller_id))).where(ok)) or 0),
        failed_payouts=int(db.scalar(select(func.count()).select_from(Payout).where(Payout.status == PayoutStatus.FAILED)) or 0),
        pending_kyc=int(db.scalar(select(func.count()).select_from(User).where(User.kyc_status == KycStatus.PENDING)) or 0),
        total_sellers=int(db.scalar(select(func.count()).select_from(User).where(User.role == Role.SELLER)) or 0),
    )


# ---------------------------------------------------------------- KYC
@router.get("/kyc", response_model=list[AdminKycOut])
def kyc_list(status_: str = Query("pending", alias="status", pattern="^(pending|approved|rejected)$"), admin: User = Depends(current_admin), db: Session = Depends(get_db)):
    users = db.scalars(select(User).where(User.role == Role.SELLER, User.kyc_status == status_).order_by(User.created_at).limit(200)).all()
    out = []
    for u in users:
        docs = db.scalars(select(KycDocument).where(KycDocument.user_id == u.id).order_by(KycDocument.created_at)).all()
        out.append(AdminKycOut(user=UserOut.model_validate(u), documents=[KycDocOut.model_validate(d) for d in docs]))
    return out


@router.get("/kyc/documents/{doc_id}")
def kyc_document(doc_id: uuid.UUID, admin: User = Depends(current_admin), db: Session = Depends(get_db)):
    doc = db.get(KycDocument, doc_id)
    if doc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Document introuvable")
    path = get_storage().path(doc.file_path)
    if not path.is_file():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Fichier introuvable")
    return FileResponse(path, headers={"Cache-Control": "private, no-store"})


def _seller(db: Session, user_id: uuid.UUID) -> User:
    u = db.get(User, user_id)
    if u is None or u.role != Role.SELLER:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Vendeur introuvable")
    return u


def _decide(db: Session, admin: User, user: User, decision: str, note: str | None) -> None:
    for d in db.scalars(select(KycDocument).where(KycDocument.user_id == user.id, KycDocument.status == KycStatus.PENDING)).all():
        d.status, d.reviewed_by, d.reviewed_at = decision, admin.id, _now()
    user.kyc_status = decision
    user.kyc_note = note
    db.commit()


@router.post("/kyc/{user_id}/approve", response_model=UserOut)
def kyc_approve(user_id: uuid.UUID, admin: User = Depends(current_admin), db: Session = Depends(get_db)):
    user = _seller(db, user_id)
    if user.kyc_status != KycStatus.PENDING:
        raise HTTPException(status.HTTP_409_CONFLICT, "Aucune vérification en attente pour ce vendeur")
    _decide(db, admin, user, KycStatus.APPROVED, None)
    log.info("KYC validé pour %s par %s", mask_email(user.email), mask_email(admin.email))
    # Les versements mis de côté partent maintenant.
    from app.tasks import release_kyc_payouts, safe_dispatch

    safe_dispatch(release_kyc_payouts, str(user.id))
    db.refresh(user)
    return user


@router.post("/kyc/{user_id}/reject", response_model=UserOut)
def kyc_reject(user_id: uuid.UUID, data: KycDecision, admin: User = Depends(current_admin), db: Session = Depends(get_db)):
    user = _seller(db, user_id)
    if user.kyc_status != KycStatus.PENDING:
        raise HTTPException(status.HTTP_409_CONFLICT, "Aucune vérification en attente pour ce vendeur")
    note = (data.note or "").strip() or "Documents illisibles ou non conformes. Merci de renvoyer des photos nettes."
    _decide(db, admin, user, KycStatus.REJECTED, note)
    log.info("KYC refusé pour %s par %s", mask_email(user.email), mask_email(admin.email))
    return user


# ---------------------------------------------------------------- Versements
def _admin_payout(p: Payout, product: str, seller: User) -> AdminPayoutOut:
    return AdminPayoutOut(
        id=p.id, order_id=p.order_id, product_name=product, gross_amount=p.gross_amount, commission_amount=p.commission_amount, net_amount=p.net_amount,
        currency=p.currency, operator=p.operator, phone_masked=mask_phone(p.phone), status=p.status, attempts=p.attempts, last_error=p.last_error,
        created_at=p.created_at, completed_at=p.completed_at, seller_name=seller.full_name, seller_email=seller.email,
    )


@router.get("/payouts", response_model=Page)
def payouts(
    status_: str | None = Query("failed", alias="status"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    admin: User = Depends(current_admin),
    db: Session = Depends(get_db),
):
    stmt = select(Payout, Product.name, User).join(Order, Order.id == Payout.order_id).join(Product, Product.id == Order.product_id).join(User, User.id == Payout.seller_id)
    if status_:
        stmt = stmt.where(Payout.status == status_)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(stmt.order_by(Payout.updated_at.desc()).offset((page - 1) * page_size).limit(page_size)).all()
    return Page(items=[_admin_payout(p, n, u) for p, n, u in rows], total=total, page=page, page_size=page_size)


@router.post("/payouts/{payout_id}/retry", response_model=AdminPayoutOut)
def retry_payout(payout_id: uuid.UUID, admin: User = Depends(current_admin), db: Session = Depends(get_db)):
    p = db.get(Payout, payout_id)
    if p is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Versement introuvable")
    if p.status != PayoutStatus.FAILED:
        raise HTTPException(status.HTTP_409_CONFLICT, "Seul un versement échoué peut être relancé")
    seller = db.get(User, p.seller_id)
    if seller.is_blocked:
        raise HTTPException(status.HTTP_409_CONFLICT, "Débloquez d'abord le compte du vendeur")
    payout_service.admin_retry(db, p)
    log.info("Versement %s relancé par %s", p.id, mask_email(admin.email))
    from app.tasks import process_payout_task, safe_dispatch

    safe_dispatch(process_payout_task, str(p.id))
    db.refresh(p)
    product = db.scalar(select(Product.name).join(Order, Order.product_id == Product.id).where(Order.id == p.order_id))
    return _admin_payout(p, product, seller)


# ---------------------------------------------------------------- Transactions
@router.get("/transactions", response_model=Page)
def transactions(
    status_: str | None = Query(None, alias="status"),
    q: str | None = Query(None, max_length=100),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    admin: User = Depends(current_admin),
    db: Session = Depends(get_db),
):
    seller = User.__table__.alias("seller")
    stmt = (
        select(Order, Product.name, seller.c.full_name, Payout.net_amount, Payout.commission_amount, Payout.status)
        .join(Product, Product.id == Order.product_id)
        .join(seller, seller.c.id == Order.seller_id)
        .outerjoin(Payout, Payout.order_id == Order.id)
    )
    if status_ in (OrderStatus.SUCCESS, OrderStatus.PENDING, OrderStatus.FAILED):
        stmt = stmt.where(Order.status == status_)
    if q and q.strip():
        like = f"%{q.strip().lower()}%"
        stmt = stmt.where(or_(func.lower(Order.customer_name).like(like), func.lower(Product.name).like(like), func.lower(seller.c.full_name).like(like), func.lower(seller.c.email).like(like)))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(stmt.order_by(Order.created_at.desc()).offset((page - 1) * page_size).limit(page_size)).all()
    items = [
        AdminTransactionOut(
            id=o.id, created_at=o.created_at, product_name=pn, customer_name=o.customer_name, customer_email=o.customer_email, phone_masked=mask_phone(o.customer_phone),
            country=o.country, operator=o.operator, amount=o.amount, currency=o.currency, status=o.status, net_amount=net if o.status == OrderStatus.SUCCESS else None,
            seller_name=sn, commission_amount=com, payout_status=ps,
        )
        for o, pn, sn, net, com, ps in rows
    ]
    return Page(items=items, total=total, page=page, page_size=page_size)


# ---------------------------------------------------------------- Comptes
@router.get("/users", response_model=Page)
def users(
    q: str | None = Query(None, max_length=100),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    admin: User = Depends(current_admin),
    db: Session = Depends(get_db),
):
    stmt = select(User).where(User.role == Role.SELLER)
    if q and q.strip():
        like = f"%{q.strip().lower()}%"
        stmt = stmt.where(or_(func.lower(User.full_name).like(like), func.lower(User.email).like(like)))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.order_by(User.created_at.desc()).offset((page - 1) * page_size).limit(page_size)).all()
    counts_p = dict(db.execute(select(Product.seller_id, func.count()).where(Product.seller_id.in_([u.id for u in rows])).group_by(Product.seller_id)).all())
    counts_s = dict(db.execute(select(Order.seller_id, func.count()).where(Order.seller_id.in_([u.id for u in rows]), Order.status == OrderStatus.SUCCESS).group_by(Order.seller_id)).all())
    items = [AdminUserOut(**UserOut.model_validate(u).model_dump(), products_count=counts_p.get(u.id, 0), sales_count=counts_s.get(u.id, 0)) for u in rows]
    return Page(items=items, total=total, page=page, page_size=page_size)


def _set_blocked(db: Session, admin: User, user_id: uuid.UUID, blocked: bool) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Compte introuvable")
    if user.role == Role.ADMIN:
        raise HTTPException(status.HTTP_409_CONFLICT, "Un compte administrateur ne peut pas être bloqué ici")
    user.is_blocked = blocked
    db.commit()
    log.info("Compte %s %s par %s", mask_email(user.email), "bloqué" if blocked else "débloqué", mask_email(admin.email))
    return user


@router.post("/users/{user_id}/block", response_model=UserOut)
def block(user_id: uuid.UUID, admin: User = Depends(current_admin), db: Session = Depends(get_db)):
    return _set_blocked(db, admin, user_id, True)


@router.post("/users/{user_id}/unblock", response_model=UserOut)
def unblock(user_id: uuid.UUID, admin: User = Depends(current_admin), db: Session = Depends(get_db)):
    return _set_blocked(db, admin, user_id, False)
