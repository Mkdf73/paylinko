from functools import lru_cache

from app.config import get_settings
from app.payments.base import PaymentProvider


@lru_cache
def get_provider() -> PaymentProvider:
    name = get_settings().payment_provider
    if name == "mock":
        from app.payments.mock import MockProvider

        return MockProvider()
    if name == "pawapay":
        from app.payments.pawapay import PawaPayProvider

        return PawaPayProvider()
    raise RuntimeError(f"PAYMENT_PROVIDER inconnu : {name}")
