"""Abstraction des agrégateurs de paiement (pawaPay, Mock, CinetPay plus tard)."""

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Literal

ProviderStatus = Literal["pending", "success", "failed"]


@dataclass
class Operator:
    code: str  # code agrégateur, ex. MTN_MOMO_CMR
    name: str  # nom affichable, ex. MTN MoMo
    deposits: bool = True
    payouts: bool = True
    min_amount: int | None = None  # unités mineures
    max_amount: int | None = None
    whole_units_only: bool = False  # l'opérateur refuse les décimales (ex. pawaPay decimalsInAmount=NONE)
    redirect_auth: bool = False  # le client confirme sur une page de l'opérateur (ex. Wave)


@dataclass
class CountryConfig:
    code: str  # ISO 3166-1 alpha-3, ex. CMR
    name: str
    currency: str
    prefix: str  # indicatif sans '+', ex. 237
    operators: list[Operator] = field(default_factory=list)


@dataclass
class DepositRequest:
    order_id: str
    amount: int  # unités mineures
    currency: str
    country: str
    operator: str
    phone: str  # MSISDN international sans '+'
    description: str
    return_url: str | None = None  # page où revient le client après une confirmation par redirection


@dataclass
class PayoutRequest:
    payout_id: str
    amount: int
    currency: str
    country: str
    operator: str
    phone: str
    description: str


@dataclass
class ProviderResult:
    provider_ref: str
    status: ProviderStatus
    failure_reason: str | None = None
    raw: dict | None = None
    authorization_url: str | None = None  # à ouvrir par le client (flux par redirection)


@dataclass
class WebhookEventData:
    """Événement normalisé extrait d'un callback agrégateur."""

    event_id: str
    kind: Literal["deposit", "payout", "other"]
    provider_ref: str
    status: ProviderStatus
    failure_reason: str | None
    raw: dict


class ProviderError(Exception):
    """Refus clair de l'agrégateur ou erreur de configuration : l'opération n'a PAS été acceptée."""


class ProviderUncertain(ProviderError):
    """Issue inconnue (coupure réseau, HTTP 5xx, UNKNOWN_ERROR) : l'opération a PEUT-ÊTRE été acceptée.

    Ne jamais conclure à l'échec ni relancer avec un nouvel identifiant : il faut d'abord
    interroger le statut avec le même identifiant (doc pawaPay, « Ensuring consistency »).
    """


class PaymentProvider(ABC):
    name: str

    @abstractmethod
    def create_deposit(self, req: DepositRequest) -> ProviderResult: ...

    @abstractmethod
    def get_deposit_status(self, provider_ref: str) -> ProviderResult: ...

    @abstractmethod
    def create_payout(self, req: PayoutRequest) -> ProviderResult: ...

    @abstractmethod
    def get_payout_status(self, provider_ref: str) -> ProviderResult: ...

    @abstractmethod
    def verify_webhook(self, headers: dict[str, str], body: bytes, url: str = "") -> bool: ...

    @abstractmethod
    def parse_webhook(self, body: bytes) -> WebhookEventData: ...

    @abstractmethod
    def list_countries_and_operators(self) -> list[CountryConfig]: ...
