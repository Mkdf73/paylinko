"""Schémas Pydantic (entrées/sorties de l'API)."""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------- Auth ----------
class RegisterIn(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    country: str = Field(min_length=3, max_length=3)
    payout_operator: str = Field(min_length=2, max_length=64)
    payout_phone: str = Field(min_length=6, max_length=20)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class RefreshIn(BaseModel):
    refresh_token: str


class TokenPair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class UserOut(ORM):
    id: uuid.UUID
    full_name: str
    email: str
    country: str
    currency: str
    role: str
    kyc_status: str
    kyc_note: str | None
    payout_operator: str | None
    payout_phone: str | None
    is_blocked: bool
    created_at: datetime


class AuthOut(TokenPair):
    user: UserOut


class MeUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    country: str | None = Field(default=None, min_length=3, max_length=3)
    payout_operator: str | None = Field(default=None, min_length=2, max_length=64)
    payout_phone: str | None = Field(default=None, min_length=6, max_length=20)
    # Obligatoire pour changer le compte de réception (protection contre le détournement des versements).
    current_password: str | None = Field(default=None, max_length=128)


class PasswordChange(BaseModel):
    current_password: str = Field(max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class KycDocOut(ORM):
    id: uuid.UUID
    kind: str
    status: str
    created_at: datetime


# ---------- Config ----------
class OperatorOut(BaseModel):
    code: str
    name: str
    deposits: bool
    payouts: bool


class CountryOut(BaseModel):
    code: str
    name: str
    currency: str
    currency_exponent: int
    prefix: str
    operators: list[OperatorOut]


# ---------- Produits ----------
class ProductOut(ORM):
    id: uuid.UUID
    name: str
    description: str
    price: int
    currency: str
    slug: str
    is_active: bool
    cover_url: str | None = None
    file_name: str | None = None
    file_size: int | None = None
    created_at: datetime
    sales_count: int = 0


class PublicProductOut(BaseModel):
    slug: str
    name: str
    description: str
    price: int
    currency: str
    currency_exponent: int
    cover_url: str | None
    seller_name: str
    file_name: str | None
    file_size: int | None
    available: bool


# ---------- Paiements ----------
class PaymentIn(BaseModel):
    slug: str
    customer_name: str = Field(min_length=2, max_length=120)
    customer_email: EmailStr
    country: str = Field(min_length=3, max_length=3)
    operator: str = Field(min_length=2, max_length=64)
    phone: str = Field(min_length=6, max_length=20)


class PaymentOut(BaseModel):
    order_id: uuid.UUID
    status: str


class OrderStatusOut(BaseModel):
    order_id: uuid.UUID
    status: str
    failure_reason: str | None
    product_name: str
    seller_name: str
    amount: int
    currency: str
    currency_exponent: int
    customer_name: str
    customer_email: str
    operator: str
    phone_masked: str
    created_at: datetime
    paid_at: datetime | None
    download_url: str | None
    download_expires_at: datetime | None
    file_name: str | None
    authorization_url: str | None = None  # confirmation chez l'opérateur (ex. Wave)


# ---------- Ventes / versements ----------
class SaleOut(BaseModel):
    id: uuid.UUID
    created_at: datetime
    product_name: str
    customer_name: str
    customer_email: str
    phone_masked: str
    country: str
    operator: str
    amount: int
    currency: str
    status: str
    net_amount: int | None


class Page(BaseModel):
    items: list
    total: int
    page: int
    page_size: int


class PayoutOut(BaseModel):
    id: uuid.UUID
    order_id: uuid.UUID
    product_name: str
    gross_amount: int
    commission_amount: int
    net_amount: int
    currency: str
    operator: str
    phone_masked: str
    status: str
    attempts: int
    last_error: str | None
    created_at: datetime
    completed_at: datetime | None


class DayPoint(BaseModel):
    date: str
    amount: int


class SellerStats(BaseModel):
    currency: str
    currency_exponent: int
    earned_today: int
    earned_month: int
    active_products: int
    last_payout: PayoutOut | None
    last_7_days: list[DayPoint]
    recent_sales: list[SaleOut]
    pending_kyc_amount: int
    total_earned: int
    sales_success: int
    sales_pending: int
    sales_failed: int
    last_12_months: list[DayPoint]


# ---------- Admin ----------
class CurrencyAmount(BaseModel):
    currency: str
    amount: int


class AdminOverview(BaseModel):
    volume_today: list[CurrencyAmount]
    commission_today: list[CurrencyAmount]
    volume_total: list[CurrencyAmount]
    commission_total: list[CurrencyAmount]
    sales_today: int
    active_sellers: int
    failed_payouts: int
    pending_kyc: int
    total_sellers: int


class AdminKycOut(BaseModel):
    user: UserOut
    documents: list[KycDocOut]


class AdminPayoutOut(PayoutOut):
    seller_name: str
    seller_email: str


class AdminTransactionOut(SaleOut):
    seller_name: str
    commission_amount: int | None
    payout_status: str | None


class KycDecision(BaseModel):
    note: str | None = Field(default=None, max_length=500)


class AdminUserOut(UserOut):
    products_count: int
    sales_count: int
