from fastapi import APIRouter

from app.money import exponent
from app.schemas import CountryOut
from app.services.catalog import get_catalog

router = APIRouter(prefix="/api/config", tags=["config"])


@router.get("/countries", response_model=list[CountryOut])
def countries():
    return [
        CountryOut(
            code=c.code,
            name=c.name,
            currency=c.currency,
            currency_exponent=exponent(c.currency),
            prefix=c.prefix,
            operators=[{"code": o.code, "name": o.name, "deposits": o.deposits, "payouts": o.payouts} for o in c.operators],
        )
        for c in sorted(get_catalog(), key=lambda c: c.name)
    ]
