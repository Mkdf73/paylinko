"""Espace vendeur : ventes (filtres, pagination, export CSV), versements, statistiques.

Un vendeur ne voit QUE ses propres données (filtre seller_id systématique).
"""

import csv
import io

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import Select, func, or_, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import current_seller
from app.logging_utils import mask_phone
from app.models import Order, OrderStatus, Payout, PayoutStatus, Product, User
from app.money import exponent, to_major_str
from app.schemas import DayPoint, Page, PayoutOut, SaleOut, SellerStats

router = APIRouter(prefix="/api/seller", tags=["vendeur"])
PERIODS = {"today": None, "7d": 7, "30d": 30, "90d": 90, "all": None}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _start_of_day(dt: datetime) -> datetime:
    return dt.replace(hour=0, minute=0, second=0, microsecond=0)


def _sales_query(seller: User, status: str | None, period: str, q: str | None) -> Select:
    stmt = select(Order, Product.name, Payout.net_amount).join(Product, Product.id == Order.product_id).outerjoin(Payout, Payout.order_id == Order.id).where(Order.seller_id == seller.id)
    if status in (OrderStatus.SUCCESS, OrderStatus.PENDING, OrderStatus.FAILED):
        stmt = stmt.where(Order.status == status)
    if period == "today":
        stmt = stmt.where(Order.created_at >= _start_of_day(_now()))
    elif PERIODS.get(period):
        stmt = stmt.where(Order.created_at >= _now() - timedelta(days=PERIODS[period]))
    if q and q.strip():
        like = f"%{q.strip().lower()}%"
        stmt = stmt.where(or_(func.lower(Order.customer_name).like(like), func.lower(Order.customer_email).like(like), func.lower(Product.name).like(like)))
    return stmt


def _sale(order: Order, product_name: str, net: int | None) -> SaleOut:
    return SaleOut(
        id=order.id,
        created_at=order.created_at,
        product_name=product_name,
        customer_name=order.customer_name,
        customer_email=order.customer_email,
        phone_masked=mask_phone(order.customer_phone),
        country=order.country,
        operator=order.operator,
        amount=order.amount,
        currency=order.currency,
        status=order.status,
        net_amount=net if order.status == OrderStatus.SUCCESS else None,
    )


@router.get("/sales", response_model=Page)
def list_sales(
    status: str | None = None,
    period: str = Query("all", pattern="^(today|7d|30d|90d|all)$"),
    q: str | None = Query(None, max_length=100),
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100),
    seller: User = Depends(current_seller),
    db: Session = Depends(get_db),
):
    stmt = _sales_query(seller, status, period, q)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(stmt.order_by(Order.created_at.desc()).offset((page - 1) * page_size).limit(page_size)).all()
    return Page(items=[_sale(o, n, net) for o, n, net in rows], total=total, page=page, page_size=page_size)


STATUS_FR = {"success": "Succès", "pending": "En attente", "failed": "Échoué"}


@router.get("/sales/export")
def export_sales(
    status: str | None = None,
    period: str = Query("all", pattern="^(today|7d|30d|90d|all)$"),
    q: str | None = Query(None, max_length=100),
    seller: User = Depends(current_seller),
    db: Session = Depends(get_db),
):
    rows = db.execute(_sales_query(seller, status, period, q).order_by(Order.created_at.desc()).limit(50_000)).all()
    buf = io.StringIO()
    buf.write("﻿")  # BOM : accents corrects dans Excel
    w = csv.writer(buf, delimiter=";")
    w.writerow(["Référence", "Date", "Produit", "Client", "Email", "Téléphone", "Pays", "Opérateur", "Montant", "Net vendeur", "Devise", "Statut"])
    for o, name, net in rows:
        s = _sale(o, name, net)
        w.writerow([
            str(s.id), s.created_at.strftime("%Y-%m-%d %H:%M"), s.product_name, s.customer_name, s.customer_email, s.phone_masked, s.country, s.operator,
            to_major_str(s.amount, s.currency), to_major_str(s.net_amount, s.currency) if s.net_amount is not None else "", s.currency, STATUS_FR.get(s.status, s.status),
        ])
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": 'attachment; filename="ventes-paylinko.csv"'})


def _payout(p: Payout, product_name: str) -> PayoutOut:
    return PayoutOut(
        id=p.id, order_id=p.order_id, product_name=product_name, gross_amount=p.gross_amount, commission_amount=p.commission_amount, net_amount=p.net_amount,
        currency=p.currency, operator=p.operator, phone_masked=mask_phone(p.phone), status=p.status, attempts=p.attempts, last_error=p.last_error,
        created_at=p.created_at, completed_at=p.completed_at,
    )


@router.get("/payouts", response_model=Page)
def list_payouts(
    status: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100),
    seller: User = Depends(current_seller),
    db: Session = Depends(get_db),
):
    stmt = select(Payout, Product.name).join(Order, Order.id == Payout.order_id).join(Product, Product.id == Order.product_id).where(Payout.seller_id == seller.id)
    if status in (PayoutStatus.PENDING_KYC, PayoutStatus.PROCESSING, PayoutStatus.SUCCESS, PayoutStatus.FAILED):
        stmt = stmt.where(Payout.status == status)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(stmt.order_by(Payout.created_at.desc()).offset((page - 1) * page_size).limit(page_size)).all()
    return Page(items=[_payout(p, n) for p, n in rows], total=total, page=page, page_size=page_size)


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


@router.get("/stats", response_model=SellerStats)
def stats(seller: User = Depends(current_seller), db: Session = Depends(get_db)):
    cur = seller.currency
    now = _now()
    today = _start_of_day(now)
    month = today.replace(day=1)

    def net_sum(*conds) -> int:
        return int(db.scalar(select(func.coalesce(func.sum(Payout.net_amount), 0)).join(Order, Order.id == Payout.order_id).where(Payout.seller_id == seller.id, Payout.currency == cur, *conds)) or 0)

    def count(status: str) -> int:
        return int(db.scalar(select(func.count()).select_from(Order).where(Order.seller_id == seller.id, Order.status == status)) or 0)

    # Séries : ventes réussies (net vendeur) des 7 derniers jours et des 12 derniers mois.
    since = (month - timedelta(days=330)).replace(day=1)
    paid = db.execute(
        select(Order.paid_at, Payout.net_amount).join(Payout, Payout.order_id == Order.id).where(Order.seller_id == seller.id, Order.status == OrderStatus.SUCCESS, Order.currency == cur, Order.paid_at >= since)
    ).all()
    days = {(today - timedelta(days=i)).strftime("%Y-%m-%d"): 0 for i in range(6, -1, -1)}
    months: dict[str, int] = {}
    y, m = since.year, since.month
    for _ in range(12):
        months[f"{y:04d}-{m:02d}"] = 0
        m += 1
        if m == 13:
            y, m = y + 1, 1
    for paid_at, net in paid:
        d = _aware(paid_at)
        if (k := d.strftime("%Y-%m-%d")) in days:
            days[k] += net
        if (k := d.strftime("%Y-%m")) in months:
            months[k] += net

    last = db.execute(
        select(Payout, Product.name).join(Order, Order.id == Payout.order_id).join(Product, Product.id == Order.product_id).where(Payout.seller_id == seller.id).order_by(Payout.created_at.desc()).limit(1)
    ).first()
    recent = db.execute(_sales_query(seller, OrderStatus.SUCCESS, "all", None).order_by(Order.created_at.desc()).limit(5)).all()
    return SellerStats(
        currency=cur,
        currency_exponent=exponent(cur),
        earned_today=net_sum(Payout.status == PayoutStatus.SUCCESS, Payout.completed_at >= today),
        earned_month=net_sum(Payout.status == PayoutStatus.SUCCESS, Payout.completed_at >= month),
        active_products=int(db.scalar(select(func.count()).select_from(Product).where(Product.seller_id == seller.id, Product.is_active.is_(True))) or 0),
        last_payout=_payout(*last) if last else None,
        last_7_days=[DayPoint(date=k, amount=v) for k, v in days.items()],
        recent_sales=[_sale(o, n, net) for o, n, net in recent],
        pending_kyc_amount=net_sum(Payout.status == PayoutStatus.PENDING_KYC),
        total_earned=net_sum(Payout.status == PayoutStatus.SUCCESS),
        sales_success=count(OrderStatus.SUCCESS),
        sales_pending=count(OrderStatus.PENDING),
        sales_failed=count(OrderStatus.FAILED),
        last_12_months=[DayPoint(date=k, amount=v) for k, v in months.items()],
    )



