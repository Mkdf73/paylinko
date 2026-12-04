"""Profil du compte connecté, mot de passe et vérification d'identité (KYC)."""

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.deps import current_seller, current_user
from app.logging_utils import get_logger, mask_email
from app.models import KycDocument, KycStatus, Product, User
from app.ratelimit import rate_limit
from app.routers.auth import validate_payout_account
from app.schemas import KycDocOut, MeUpdate, PasswordChange, UserOut
from app.security import hash_password, verify_password
from app.storage import IMAGE_TYPES, get_storage, save_upload

router = APIRouter(prefix="/api/me", tags=["me"])
log = get_logger(__name__)
KYC_KINDS = ("id_front", "id_back", "selfie")


@router.get("", response_model=UserOut)
def me(user: User = Depends(current_user)):
    return user


@router.patch("", response_model=UserOut, dependencies=[Depends(rate_limit("me-update", 20, 600))])
def update_me(data: MeUpdate, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if data.full_name is not None:
        user.full_name = data.full_name.strip()
    wants_account_change = (
        (data.country and data.country.upper() != user.country)
        or (data.payout_operator and data.payout_operator != user.payout_operator)
        or (data.payout_phone is not None)
    )
    if wants_account_change:
        if not data.current_password or not verify_password(data.current_password, user.password_hash):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Mot de passe actuel requis pour changer le compte de réception")
        new_country = (data.country or user.country).upper()
        if new_country != user.country and db.scalar(select(func.count()).select_from(Product).where(Product.seller_id == user.id)):
            raise HTTPException(status.HTTP_409_CONFLICT, "Vos produits sont en " + user.currency + " : vous ne pouvez pas changer de pays de réception.")
        country, currency, msisdn = validate_payout_account(new_country, data.payout_operator or user.payout_operator or "", data.payout_phone or user.payout_phone or "")
        user.country, user.currency, user.payout_phone = country, currency, msisdn
        user.payout_operator = data.payout_operator or user.payout_operator
        log.info("Compte de réception modifié pour %s", mask_email(user.email))
    db.commit()
    return user


@router.post("/password", status_code=204, dependencies=[Depends(rate_limit("password", 10, 3600))])
def change_password(data: PasswordChange, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not verify_password(data.current_password, user.password_hash):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Mot de passe actuel incorrect")
    user.password_hash = hash_password(data.new_password)
    db.commit()


@router.get("/kyc", response_model=list[KycDocOut])
def my_kyc(user: User = Depends(current_seller), db: Session = Depends(get_db)):
    return db.scalars(select(KycDocument).where(KycDocument.user_id == user.id).order_by(KycDocument.created_at.desc())).all()


@router.post("/kyc", response_model=UserOut, dependencies=[Depends(rate_limit("kyc", 10, 3600))])
async def submit_kyc(
    id_front: UploadFile = File(...),
    id_back: UploadFile = File(...),
    selfie: UploadFile = File(...),
    user: User = Depends(current_seller),
    db: Session = Depends(get_db),
):
    """Recto + verso de la pièce d'identité + selfie. Images uniquement, taille limitée, noms aléatoires."""
    if user.kyc_status == KycStatus.APPROVED:
        raise HTTPException(status.HTTP_409_CONFLICT, "Votre identité est déjà vérifiée")
    max_mb = get_settings().max_kyc_mb
    saved: list[tuple[str, str]] = []
    try:
        for kind, f in (("id_front", id_front), ("id_back", id_back), ("selfie", selfie)):
            key, _ = await save_upload(f, "kyc", IMAGE_TYPES, max_mb)
            saved.append((kind, key))
    except HTTPException:
        for _, key in saved:
            get_storage().delete(key)
        raise
    # Les anciens documents en attente ou refusés sont remplacés.
    for old in db.scalars(select(KycDocument).where(KycDocument.user_id == user.id, KycDocument.status != KycStatus.APPROVED)).all():
        get_storage().delete(old.file_path)
        db.delete(old)
    for kind, key in saved:
        db.add(KycDocument(user_id=user.id, kind=kind, file_path=key, status=KycStatus.PENDING))
    user.kyc_status = KycStatus.PENDING
    user.kyc_note = None
    db.commit()
    log.info("Pièces KYC envoyées par %s", mask_email(user.email))
    return user
