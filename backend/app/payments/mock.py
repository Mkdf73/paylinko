"""MockProvider : simule un agrégateur Mobile Money pour le développement local.

Comportement des encaissements selon les 2 derniers chiffres du numéro client :
  - ...00 -> échec (solde insuffisant)
  - ...99 -> reste en attente (le client ne confirme jamais)
  - autre -> succès après MOCK_DEPOSIT_DELAY_SECONDS secondes

Versements (MOCK_PAYOUT_FAIL) :
  - never  : toujours réussis
  - always : toujours échoués (pour tester les relances et l'admin)
  - phone  : échec si le numéro du vendeur finit par 00, sinon succès

Le simulateur est sans état : l'issue et l'heure de création sont encodées dans
la référence, ce qui permet à l'API et au worker Celery de lire le même statut.
"""

import hashlib
import hmac
import json
import time
import uuid

from app.config import get_settings
from app.payments.base import (
    CountryConfig,
    DepositRequest,
    Operator,
    PaymentProvider,
    PayoutRequest,
    ProviderError,
    ProviderResult,
    WebhookEventData,
)

# Catalogue simulé, calqué sur la couverture d'un agrégateur panafricain.
_CATALOG = [
    ("CMR", "Cameroun", "XAF", "237", [("MTN_MOMO_CMR", "MTN MoMo"), ("ORANGE_CMR", "Orange Money")]),
    ("CIV", "Côte d'Ivoire", "XOF", "225", [("MTN_MOMO_CIV", "MTN MoMo"), ("ORANGE_CIV", "Orange Money"), ("WAVE_CIV", "Wave")]),
    ("SEN", "Sénégal", "XOF", "221", [("ORANGE_SEN", "Orange Money"), ("FREE_SEN", "Free Money"), ("WAVE_SEN", "Wave")]),
    ("BEN", "Bénin", "XOF", "229", [("MTN_MOMO_BEN", "MTN MoMo"), ("MOOV_BEN", "Moov Money")]),
    ("BFA", "Burkina Faso", "XOF", "226", [("ORANGE_BFA", "Orange Money"), ("MOOV_BFA", "Moov Money")]),
    ("TGO", "Togo", "XOF", "228", [("MOOV_TGO", "Moov Money"), ("TMONEY_TGO", "T-Money")]),
    ("GAB", "Gabon", "XAF", "241", [("AIRTEL_GAB", "Airtel Money")]),
    ("COG", "Congo-Brazzaville", "XAF", "242", [("MTN_MOMO_COG", "MTN MoMo"), ("AIRTEL_COG", "Airtel Money")]),
    ("COD", "RD Congo", "CDF", "243", [("VODACOM_MPESA_COD", "M-Pesa"), ("AIRTEL_COD", "Airtel Money"), ("ORANGE_COD", "Orange Money")]),
    ("KEN", "Kenya", "KES", "254", [("MPESA_KEN", "M-Pesa")]),
    ("GHA", "Ghana", "GHS", "233", [("MTN_MOMO_GHA", "MTN MoMo"), ("AIRTELTIGO_GHA", "AirtelTigo"), ("VODAFONE_GHA", "Telecel Cash")]),
    ("NGA", "Nigeria", "NGN", "234", [("MTN_MOMO_NGA", "MTN MoMo"), ("AIRTEL_NGA", "Airtel")]),
    ("RWA", "Rwanda", "RWF", "250", [("MTN_MOMO_RWA", "MTN MoMo"), ("AIRTEL_RWA", "Airtel Money")]),
    ("UGA", "Ouganda", "UGX", "256", [("MTN_MOMO_UGA", "MTN MoMo"), ("AIRTEL_OAPI_UGA", "Airtel Money")]),
    ("TZA", "Tanzanie", "TZS", "255", [("VODACOM_TZA", "M-Pesa"), ("AIRTEL_TZA", "Airtel Money"), ("TIGO_TZA", "Tigo Pesa")]),
    ("ZMB", "Zambie", "ZMW", "260", [("MTN_MOMO_ZMB", "MTN MoMo"), ("AIRTEL_OAPI_ZMB", "Airtel Money")]),
    ("MWI", "Malawi", "MWK", "265", [("AIRTEL_MWI", "Airtel Money"), ("TNM_MWI", "TNM Mpamba")]),
    ("SLE", "Sierra Leone", "SLE", "232", [("ORANGE_SLE", "Orange Money")]),
]


def _sign(body: bytes) -> str:
    return hmac.new(get_settings().mock_webhook_secret.encode(), body, hashlib.sha256).hexdigest()


class MockProvider(PaymentProvider):
    name = "mock"

    # --- encodage de la référence : mock{kind}_{uuid}_{epoch}_{issue} ---
    @staticmethod
    def _ref(kind: str, outcome: str) -> str:
        return f"mock{kind}_{uuid.uuid4().hex}_{int(time.time())}_{outcome}"

    @staticmethod
    def _decode(ref: str) -> tuple[str, int, str]:
        try:
            kind, _uid, ts, outcome = ref.split("_")
            return kind, int(ts), outcome
        except ValueError as e:
            raise ProviderError("Référence inconnue") from e

    # --- encaissements ---
    def create_deposit(self, req: DepositRequest) -> ProviderResult:
        outcome = "f" if req.phone.endswith("00") else "p" if req.phone.endswith("99") else "s"
        return ProviderResult(provider_ref=self._ref("dep", outcome), status="pending", raw={"accepted": True})

    def get_deposit_status(self, provider_ref: str) -> ProviderResult:
        _kind, ts, outcome = self._decode(provider_ref)
        if outcome == "p" or time.time() - ts < get_settings().mock_deposit_delay_seconds:
            return ProviderResult(provider_ref, "pending", raw={"status": "SUBMITTED"})
        if outcome == "f":
            return ProviderResult(provider_ref, "failed", "Solde insuffisant (simulation)", raw={"status": "FAILED"})
        return ProviderResult(provider_ref, "success", raw={"status": "COMPLETED"})

    # --- versements ---
    def create_payout(self, req: PayoutRequest) -> ProviderResult:
        mode = get_settings().mock_payout_fail
        fail = mode == "always" or (mode == "phone" and req.phone.endswith("00"))
        if fail:
            raise ProviderError("Versement refusé par l'opérateur (simulation)")
        return ProviderResult(provider_ref=self._ref("pay", "s"), status="success", raw={"status": "COMPLETED"})

    def get_payout_status(self, provider_ref: str) -> ProviderResult:
        _kind, _ts, outcome = self._decode(provider_ref)
        return ProviderResult(provider_ref, "success" if outcome == "s" else "failed", raw={"status": "COMPLETED"})

    # --- webhooks ---
    def verify_webhook(self, headers: dict[str, str], body: bytes, url: str = "") -> bool:
        sig = {k.lower(): v for k, v in headers.items()}.get("x-mock-signature", "")
        return hmac.compare_digest(sig, _sign(body))

    def parse_webhook(self, body: bytes) -> WebhookEventData:
        data = json.loads(body)
        return WebhookEventData(
            event_id=f"mock:{data['provider_ref']}:{data['status']}",
            kind=data.get("kind", "deposit"),
            provider_ref=data["provider_ref"],
            status=data["status"],
            failure_reason=data.get("failure_reason"),
            raw=data,
        )

    @staticmethod
    def build_webhook(kind: str, provider_ref: str, status: str, failure_reason: str | None = None) -> tuple[bytes, dict]:
        body = json.dumps({"kind": kind, "provider_ref": provider_ref, "status": status, "failure_reason": failure_reason}).encode()
        return body, {"X-Mock-Signature": _sign(body), "Content-Type": "application/json"}

    # --- configuration ---
    def list_countries_and_operators(self) -> list[CountryConfig]:
        return [
            CountryConfig(code=c, name=n, currency=cur, prefix=p, operators=[Operator(code=oc, name=on) for oc, on in ops])
            for c, n, cur, p, ops in _CATALOG
        ]
