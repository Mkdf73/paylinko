"""Configuration de l'application, lue depuis les variables d'environnement / .env."""

from decimal import Decimal
from functools import lru_cache

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "PayLinko"
    environment: str = "development"  # development | test | production

    database_url: str = "postgresql+psycopg://paylinko:paylinko@localhost:5432/paylinko"
    redis_url: str = "redis://localhost:6379/0"

    jwt_secret: str = "change-me"
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 30
    refresh_token_days: int = 14

    # Commission PayLinko : taux unique (10 % par défaut).
    commission_rate: Decimal = Decimal("0.10")
    # Commission dégressive (prévue, désactivée par défaut).
    commission_tiers_enabled: bool = False
    # "seuil_CA:taux,..." — CA cumulé en unités majeures de la devise du vendeur.
    commission_tiers: str = "0:0.10,1000000:0.07,5000000:0.05"

    payment_provider: str = "mock"  # mock | pawapay
    pawapay_api_token: str = ""
    pawapay_base_url: str = "https://api.sandbox.pawapay.io"
    # Signature des callbacks pawaPay : RFC 9421, ECDSA P-256, clés publiques de pawaPay (pas de secret partagé).
    # À activer dans le dashboard pawaPay (« signed callbacks ») puis ici.
    pawapay_verify_signatures: bool = False
    # URL de callback EXACTEMENT telle que saisie dans le dashboard pawaPay (sert à vérifier la signature).
    pawapay_callback_url: str = ""

    # Simulateur (MockProvider)
    mock_deposit_delay_seconds: int = 4
    mock_webhook_secret: str = "mock-secret"
    mock_payout_fail: str = "phone"  # never | always | phone (numéro finissant par 00)

    frontend_url: str = "http://localhost:5173"
    public_base_url: str = "http://localhost:8000"
    # URL que le worker utilise pour joindre l'API (simulateur de webhooks). Vide = PUBLIC_BASE_URL.
    internal_base_url: str = ""
    storage_dir: str = "./storage"

    max_cover_mb: int = 5
    max_product_file_mb: int = 100
    max_kyc_mb: int = 8

    download_token_hours: int = 24
    payout_max_retries: int = 3
    countries_cache_seconds: int = 3600

    celery_eager: bool = False
    rate_limit_enabled: bool = True

    @field_validator("commission_rate")
    @classmethod
    def _rate_range(cls, v: Decimal) -> Decimal:
        if not (Decimal("0") <= v < Decimal("1")):
            raise ValueError("COMMISSION_RATE doit être entre 0 et 1")
        return v

    @property
    def cors_origins(self) -> list[str]:
        return [o.strip() for o in self.frontend_url.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
