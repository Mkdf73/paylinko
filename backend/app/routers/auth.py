import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.logging_utils import get_logger, mask_email
from app.models import Role, User
from app.phone import is_plausible_msisdn, normalize_msisdn
from app.ratelimit import rate_limit
from app.schemas import AuthOut, LoginIn, RefreshIn, RegisterIn, TokenPair, UserOut
from app.security import TokenError, create_access_token, create_refresh_token, decode_token, hash_password, verify_password
from app.services.catalog import find_country, find_operator

router = APIRouter(prefix="/api/auth", tags=["auth"])
log = get_logger(__name__)


def tokens_for(user: User) -> dict:
    return {"access_token": create_access_token(user.id, user.role), "refresh_token": create_refresh_token(user.id, user.role)}


def validate_payout_account(country_code: str, operator: str, phone: str) -> tuple[str, str, str]:
    """Vérifie pays/opérateur auprès du catalogue de l'agrégateur. Retourne (pays, devise, msisdn)."""
    country = find_country(country_code)
    if country is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Pays non pris en charge")
    op = find_operator(country, operator)
    if op is None or not op.payouts:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Opérateur non disponible pour les versements dans ce pays")
    msisdn = normalize_msisdn(phone, country.prefix)
    if not is_plausible_msisdn(msisdn, country.prefix):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Numéro Mobile Money invalide")
    return country.code, country.currency, msisdn


@router.post("/register", response_model=AuthOut, status_code=201, dependencies=[Depends(rate_limit("register", 10, 3600))])
def register(data: RegisterIn, db: Session = Depends(get_db)):
    email = data.email.lower()
    if db.scalar(select(User).where(func.lower(User.email) == email)):
        raise HTTPException(status.HTTP_409_CONFLICT, "Un compte existe déjà avec cet email")
    country, currency, msisdn = validate_payout_account(data.country, data.payout_operator, data.payout_phone)
    user = User(
        full_name=data.full_name.strip(),
        email=email,
        password_hash=hash_password(data.password),
        country=country,
        currency=currency,
        role=Role.SELLER,
        payout_operator=data.payout_operator,
        payout_phone=msisdn,
    )
    db.add(user)
    db.commit()
    log.info("Nouveau vendeur inscrit %s (%s)", mask_email(email), country)
    return {**tokens_for(user), "user": UserOut.model_validate(user)}


@router.post("/login", response_model=AuthOut, dependencies=[Depends(rate_limit("login", 10, 60))])
def login(data: LoginIn, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(func.lower(User.email) == data.email.lower()))
    if user is None or not verify_password(data.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Email ou mot de passe incorrect")
    if user.is_blocked:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Compte bloqué. Contactez le support.")
    return {**tokens_for(user), "user": UserOut.model_validate(user)}


@router.post("/refresh", response_model=TokenPair, dependencies=[Depends(rate_limit("refresh", 30, 60))])
def refresh(data: RefreshIn, db: Session = Depends(get_db)):
    try:
        payload = decode_token(data.refresh_token, "refresh")
    except TokenError as e:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, str(e)) from e
    user = db.get(User, uuid.UUID(payload["sub"]))
    if user is None or user.is_blocked:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session invalide")
    return tokens_for(user)
