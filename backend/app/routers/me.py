from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import current_user
from app.models import User
from app.routers.auth import validate_payout_account
from app.schemas import MeUpdate, UserOut

router = APIRouter(prefix="/api/me", tags=["me"])


@router.get("", response_model=UserOut)
def me(user: User = Depends(current_user)):
    return user


@router.patch("", response_model=UserOut)
def update_me(data: MeUpdate, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if data.full_name is not None:
        user.full_name = data.full_name.strip()
    if data.country or data.payout_operator or data.payout_phone:
        country, currency, msisdn = validate_payout_account(
            data.country or user.country,
            data.payout_operator or user.payout_operator or "",
            data.payout_phone or user.payout_phone or "",
        )
        user.country, user.currency, user.payout_phone = country, currency, msisdn
        user.payout_operator = data.payout_operator or user.payout_operator
    db.commit()
    return user
