"""Connecteur pawaPay — API Merchant v2 (https://docs.pawapay.io/v2).

Points clés tirés de la documentation officielle :
  * Auth : en-tête « Authorization: Bearer <PAWAPAY_API_TOKEN> ». Sandbox : https://api.sandbox.pawapay.io
  * Encaissement : POST /v2/deposits, statut : GET /v2/deposits/{depositId}
  * Versement    : POST /v2/payouts,  statut : GET /v2/payouts/{payoutId}
  * Configuration : GET /v2/active-conf (pays, opérateurs, limites, décimales)
  * Les identifiants (depositId, payoutId) sont des UUID v4 générés PAR NOUS et enregistrés AVANT l'appel ;
    la requête est idempotente (DUPLICATE_IGNORED en cas de répétition).
  * Réponse d'initiation : ACCEPTED / REJECTED (+ failureReason) / DUPLICATE_IGNORED.
    HTTP 5xx ou UNKNOWN_ERROR : issue inconnue -> vérifier le statut avant toute conclusion.
  * Statuts : ACCEPTED, (ENQUEUED pour les versements), PROCESSING, IN_RECONCILIATION -> en cours ;
    COMPLETED -> succès ; FAILED -> échec ; NOT_FOUND -> jamais parvenu chez pawaPay (échec sûr).
  * Montant : chaîne en unités MAJEURES, sans zéro final (regex ^([0]|([1-9][0-9]{0,17}))([.][0-9]{0,3}[1-9])?$).
  * Callbacks : URL configurée dans le dashboard pawaPay (pas par requête). Signature RFC 9421
    ECDSA P-256 / SHA-256, Content-Digest SHA-512, clés publiques via GET /v2/public-key/http.
"""

import base64
import hashlib
import json
import re
import threading
import time
import unicodedata
from decimal import Decimal

import httpx
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec

from app.config import get_settings
from app.logging_utils import get_logger
from app.money import to_minor, unit
from app.payments.base import (
    CountryConfig,
    DepositRequest,
    Operator,
    PaymentProvider,
    PayoutRequest,
    ProviderError,
    ProviderResult,
    ProviderUncertain,
    WebhookEventData,
)

log = get_logger(__name__)

# Messages en français pour les codes d'échec documentés (docs/failure_codes).
FAILURE_MESSAGES = {
    "PAYMENT_NOT_APPROVED": "Paiement non confirmé : le code PIN n'a pas été saisi à temps.",
    "INSUFFICIENT_BALANCE": "Solde Mobile Money insuffisant.",
    "PAYMENT_IN_PROGRESS": "Une autre transaction est déjà en cours sur ce numéro. Réessayez dans un instant.",
    "PAYER_NOT_FOUND": "Ce numéro n'est pas un compte de l'opérateur choisi.",
    "PAYER_LIMIT_REACHED": "Plafond du compte Mobile Money atteint.",
    "RECIPIENT_NOT_FOUND": "Le numéro de réception n'est pas un compte de l'opérateur choisi.",
    "WALLET_LIMIT_REACHED": "Plafond du compte Mobile Money atteint.",
    "CUSTOMER_NOT_ELIGIBLE": "Le compte Mobile Money ne permet pas cette opération (compte bloqué ou KYC opérateur incomplet).",
    "PAWAPAY_WALLET_OUT_OF_FUNDS": "Solde PayLinko insuffisant chez l'agrégateur : approvisionner le portefeuille pawaPay.",
    "MANUALLY_CANCELLED": "Versement annulé manuellement chez l'agrégateur.",
    "UNSPECIFIED_FAILURE": "L'opérateur a refusé l'opération sans donner de motif.",
    "UNKNOWN_ERROR": "Erreur inconnue chez l'agrégateur.",
    "PROVIDER_TEMPORARILY_UNAVAILABLE": "L'opérateur est momentanément indisponible. Réessayez plus tard ou choisissez un autre opérateur.",
    "INVALID_PHONE_NUMBER": "Numéro Mobile Money invalide.",
    "INVALID_AMOUNT": "Montant non accepté par l'opérateur (décimales).",
    "AMOUNT_OUT_OF_BOUNDS": "Montant hors des limites de l'opérateur.",
    "INVALID_CURRENCY": "Devise non acceptée par l'opérateur.",
    "INVALID_PROVIDER": "Opérateur non valide pour cette opération.",
    "DEPOSITS_NOT_ALLOWED": "Les paiements ne sont pas activés pour cet opérateur.",
    "PAYOUTS_NOT_ALLOWED": "Les versements ne sont pas activés pour cet opérateur.",
}
_PENDING = {"ACCEPTED", "ENQUEUED", "PROCESSING", "IN_RECONCILIATION", "SUBMITTED"}
_PUBLIC_KEYS_TTL = 24 * 3600
_PUBLIC_KEYS_MIN_INTERVAL = 300


def format_amount(amount_minor: int, currency: str) -> str:
    """5000 XAF -> '5000' ; 15050 KES -> '150.5' ; 15000 KES -> '150' (pas de zéro final, cf. regex pawaPay)."""
    d = Decimal(amount_minor) / unit(currency)
    s = format(d.normalize(), "f")
    return s.rstrip("0").rstrip(".") if "." in s else s


def customer_message(text: str) -> str:
    """customerMessage : 4 à 22 caractères, lettres/chiffres/espaces uniquement (sans accent)."""
    ascii_text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    clean = re.sub(r"\s+", " ", re.sub(r"[^A-Za-z0-9 ]", " ", ascii_text)).strip()[:22].strip()
    return clean if len(clean) >= 4 else "PayLinko achat"


def _failure(data: dict) -> tuple[str | None, str | None]:
    fr = data.get("failureReason") or {}
    code = fr.get("failureCode")
    return code, (FAILURE_MESSAGES.get(code) if code else None) or fr.get("failureMessage")


def verify_callback_signature(method: str, url: str, headers: dict[str, str], raw_body: bytes, public_keys: dict[str, str], now: float | None = None) -> bool:
    """Vérifie un callback signé selon RFC 9421, comme l'exemple Python de la doc pawaPay.

    `url` est l'URL de callback EXACTEMENT telle que saisie dans le dashboard pawaPay
    (et non celle reçue, qu'un proxy peut réécrire).
    """
    h = {k.lower(): v for k, v in headers.items()}
    now = time.time() if now is None else now
    # 1. Intégrité du corps (Content-Digest SHA-512, sur les octets bruts).
    digest = re.search(r"sha-512=:([^:]+):", h.get("content-digest", ""))
    if not digest or digest.group(1) != base64.b64encode(hashlib.sha512(raw_body).digest()).decode():
        return False
    # 2. Paramètres de signature : algorithme, expiration, composants couverts.
    sig_input = re.match(r"^sig-pp=(\(([^)]*)\)(.*))$", h.get("signature-input", ""))
    signature = re.search(r"sig-pp=:([^:]+):", h.get("signature", ""))
    if not sig_input or not signature:
        return False
    params, component_list, metadata = sig_input.groups()
    components = [c.strip('"') for c in component_list.split(" ") if c]
    alg = re.search(r';alg="([^"]+)"', metadata)
    key_id = re.search(r';keyid="([^"]+)"', metadata)
    expires = re.search(r";expires=(\d+)", metadata)
    if not alg or alg.group(1) != "ecdsa-p256-sha256" or not key_id or not expires or int(expires.group(1)) <= now:
        return False
    m = re.match(r"^https?://([^/?#]+)([^?#]*)(\?[^#]*)?", url)
    if not m:
        return False
    authority, path, query = m.groups()
    required = {"@method", "@authority", "@path", "content-digest"} | ({"@query"} if query is not None else set())
    if not required.issubset(components):
        return False
    # 3. Base de signature reconstruite à partir des composants listés.
    derived = {"@method": method.upper(), "@authority": authority, "@path": path or "/", "@query": query}
    lines = []
    for name in components:
        value = derived.get(name) if name.startswith("@") else h.get(name)
        if value is None:
            return False
        lines.append(f'"{name}": {value}')
    lines.append(f'"@signature-params": {params}')
    # 4. Vérification ECDSA (signature encodée DER) avec la clé publique désignée par keyid.
    pem = public_keys.get(key_id.group(1))
    if not pem:
        return False
    try:
        key = serialization.load_pem_public_key(pem.encode())
        if not isinstance(key, ec.EllipticCurvePublicKey):
            return False
        key.verify(base64.b64decode(signature.group(1)), "\n".join(lines).encode(), ec.ECDSA(hashes.SHA256()))
        return True
    except (InvalidSignature, ValueError, TypeError):
        return False


class PawaPayProvider(PaymentProvider):
    name = "pawapay"

    def __init__(self, client: httpx.Client | None = None):
        s = get_settings()
        if not s.pawapay_api_token and client is None:
            raise RuntimeError("PAWAPAY_API_TOKEN manquant dans .env")
        self._client = client or httpx.Client(
            base_url=s.pawapay_base_url.rstrip("/"),
            headers={"Authorization": f"Bearer {s.pawapay_api_token}", "Content-Type": "application/json", "Accept": "application/json"},
            timeout=httpx.Timeout(30.0, connect=10.0),
        )
        self._keys: dict[str, str] = {}
        self._keys_fetched_at = 0.0
        self._keys_tried_at = 0.0
        self._keys_lock = threading.Lock()

    # ------------------------------------------------------------------ HTTP
    def _call(self, method: str, path: str, body: dict | None = None) -> dict | list:
        try:
            r = self._client.request(method, path, json=body)
        except httpx.HTTPError as e:
            # Coupure réseau / délai : la requête a pu atteindre pawaPay.
            raise ProviderUncertain(f"pawaPay injoignable ({type(e).__name__})") from e
        if r.status_code >= 500:
            raise ProviderUncertain(f"pawaPay HTTP {r.status_code}")
        try:
            data = r.json()
        except ValueError as e:
            raise ProviderUncertain(f"Réponse pawaPay illisible (HTTP {r.status_code})") from e
        if r.status_code >= 400:
            code, msg = _failure(data if isinstance(data, dict) else {})
            log.error("pawaPay a refusé %s %s : HTTP %s %s", method, path, r.status_code, code)
            raise ProviderError(msg or f"Requête refusée par pawaPay (HTTP {r.status_code})")
        return data

    # ------------------------------------------------------------------ Encaissements
    def create_deposit(self, req: DepositRequest) -> ProviderResult:
        body: dict = {
            "depositId": req.order_id,
            "amount": format_amount(req.amount, req.currency),
            "currency": req.currency,
            "payer": {"type": "MMO", "accountDetails": {"phoneNumber": req.phone, "provider": req.operator}},
            "customerMessage": customer_message(req.description),
            "clientReferenceId": req.order_id,
        }
        if req.return_url:
            # Flux par redirection (Wave) : le client revient sur sa page de commande.
            body["successfulUrl"] = req.return_url
            body["failedUrl"] = req.return_url
        data = self._call("POST", "/v2/deposits", body)
        return self._initiation(req.order_id, data)

    def get_deposit_status(self, provider_ref: str) -> ProviderResult:
        return self._status("/v2/deposits/", provider_ref)

    # ------------------------------------------------------------------ Versements
    def create_payout(self, req: PayoutRequest) -> ProviderResult:
        body = {
            "payoutId": req.payout_id,
            "amount": format_amount(req.amount, req.currency),
            "currency": req.currency,
            "recipient": {"type": "MMO", "accountDetails": {"phoneNumber": req.phone, "provider": req.operator}},
            "customerMessage": customer_message(req.description),
            "clientReferenceId": req.payout_id,
        }
        result = self._initiation(req.payout_id, self._call("POST", "/v2/payouts", body))
        if result.status == "failed":
            # REJECTED : jamais accepté -> on peut réessayer plus tard avec un nouvel identifiant.
            raise ProviderError(result.failure_reason or "Versement refusé par pawaPay")
        return result

    def get_payout_status(self, provider_ref: str) -> ProviderResult:
        return self._status("/v2/payouts/", provider_ref)

    # ------------------------------------------------------------------ Lecture des statuts
    @staticmethod
    def _initiation(ref: str, data: dict) -> ProviderResult:
        status = data.get("status")
        if status in ("ACCEPTED", "DUPLICATE_IGNORED"):
            return ProviderResult(ref, "pending", raw=data)
        if status == "REJECTED":
            code, msg = _failure(data)
            return ProviderResult(ref, "failed", msg or "Opération refusée par l'opérateur", raw=data)
        # Pas de statut (ex. UNKNOWN_ERROR) : ne rien conclure.
        raise ProviderUncertain(f"Réponse d'initiation sans statut exploitable : {data.get('failureReason')}")

    def _status(self, prefix: str, ref: str) -> ProviderResult:
        data = self._call("GET", prefix + ref)
        if data.get("status") == "NOT_FOUND":
            # Selon la doc : jamais parvenu chez pawaPay -> échec sûr.
            return ProviderResult(ref, "failed", "Opération introuvable chez l'agrégateur", raw=data)
        if data.get("status") != "FOUND" or not isinstance(data.get("data"), dict):
            raise ProviderUncertain("Statut pawaPay inattendu")
        return self._map(ref, data["data"])

    @staticmethod
    def _map(ref: str, d: dict) -> ProviderResult:
        st = d.get("status")
        auth_url = d.get("authorizationUrl") if d.get("nextStep") == "REDIRECT_TO_AUTH_URL" else None
        if st == "COMPLETED":
            return ProviderResult(ref, "success", raw=d)
        if st == "FAILED":
            _code, msg = _failure(d)
            return ProviderResult(ref, "failed", msg or "Opération refusée par l'opérateur", raw=d)
        if st not in _PENDING:
            log.error("Statut pawaPay inconnu pour %s : %s (laissé en attente)", ref, st)
        return ProviderResult(ref, "pending", raw=d, authorization_url=auth_url)

    # ------------------------------------------------------------------ Callbacks
    def _public_keys(self, key_id: str | None) -> dict[str, str]:
        with self._keys_lock:
            stale = time.time() - self._keys_fetched_at > _PUBLIC_KEYS_TTL
            missing = key_id is not None and key_id not in self._keys
            if (stale or missing) and time.time() - self._keys_tried_at > _PUBLIC_KEYS_MIN_INTERVAL:
                self._keys_tried_at = time.time()
                try:
                    keys = {k["id"]: k["key"] for k in self._call("GET", "/v2/public-key/http")}
                    if not keys:
                        raise ValueError("liste vide")
                    self._keys, self._keys_fetched_at = keys, time.time()
                except (ProviderError, ValueError, KeyError, TypeError) as e:
                    log.error("Clés publiques pawaPay indisponibles : %s", e)
            return self._keys

    def verify_webhook(self, headers: dict[str, str], body: bytes, url: str = "") -> bool:
        s = get_settings()
        if not s.pawapay_verify_signatures:
            # Callbacks non signés (option désactivée dans le dashboard) : le contenu n'est de toute façon
            # jamais cru, le statut est relu côté serveur chez pawaPay avant toute action.
            return True
        h = {k.lower(): v for k, v in headers.items()}
        key_id = re.search(r';keyid="([^"]+)"', h.get("signature-input", ""))
        keys = self._public_keys(key_id.group(1) if key_id else None)
        return verify_callback_signature("POST", s.pawapay_callback_url or url, h, body, keys)

    def parse_webhook(self, body: bytes) -> WebhookEventData:
        data = json.loads(body)
        if not isinstance(data, dict):
            raise ValueError("Callback pawaPay invalide")
        for field, kind in (("depositId", "deposit"), ("payoutId", "payout")):
            if data.get(field):
                ref = str(data[field])
                _code, msg = _failure(data)
                st = data.get("status", "")
                status = "success" if st == "COMPLETED" else "failed" if st == "FAILED" else "pending"
                return WebhookEventData(event_id=f"pawapay:{kind}:{ref}:{st}", kind=kind, provider_ref=ref, status=status, failure_reason=msg, raw=data)
        # Remboursements, relevés… : non utilisés par PayLinko, accusés de réception sans traitement.
        ref = str(data.get("refundId") or data.get("statementId") or hashlib.sha256(body).hexdigest()[:32])
        return WebhookEventData(event_id=f"pawapay:other:{ref}:{data.get('status', '')}", kind="other", provider_ref=ref, status="pending", failure_reason=None, raw=data)

    # ------------------------------------------------------------------ Configuration active
    def list_countries_and_operators(self) -> list[CountryConfig]:
        data = self._call("GET", "/v2/active-conf")
        out: list[CountryConfig] = []
        for c in data.get("countries", []):
            names = c.get("displayName") or {}
            # Une devise par pays dans PayLinko (pas de conversion). RDC : CDF prioritaire sur USD.
            currencies = sorted({cur["currency"] for p in c.get("providers", []) for cur in p.get("currencies", [])}, key=lambda x: (x == "USD", x))
            if not currencies:
                continue
            currency = currencies[0]
            if len(currencies) > 1:
                log.info("pawaPay : %s propose %s, PayLinko utilise %s", c.get("country"), currencies, currency)
            ops: list[Operator] = []
            for p in c.get("providers", []):
                cur = next((x for x in p.get("currencies", []) if x.get("currency") == currency), None)
                if cur is None:
                    continue
                types = cur.get("operationTypes") or {}
                dep, pay = types.get("DEPOSIT"), types.get("PAYOUT")
                if not dep and not pay:
                    continue
                cfg = dep or pay
                ops.append(
                    Operator(
                        code=p["provider"],
                        name=p.get("displayName") or p["provider"],
                        # PREAUTH (code OTP saisi avant paiement, ex. Orange Burkina) : non pris en charge par l'interface.
                        deposits=bool(dep) and dep.get("authType") != "PREAUTH" and dep.get("status") != "CLOSED",
                        payouts=bool(pay) and pay.get("status") != "CLOSED",
                        min_amount=_minor_or_none(dep.get("minAmount") if dep else None, currency),
                        max_amount=_minor_or_none(dep.get("maxAmount") if dep else None, currency),
                        whole_units_only=cfg.get("decimalsInAmount") == "NONE",
                        redirect_auth=bool(dep) and dep.get("authType") == "REDIRECT_AUTH",
                    )
                )
            if ops:
                out.append(CountryConfig(code=c["country"], name=names.get("fr") or names.get("en") or c["country"], currency=currency, prefix=str(c.get("prefix", "")), operators=ops))
        return out


def _minor_or_none(value: str | None, currency: str) -> int | None:
    if not value:
        return None
    try:
        return to_minor(value, currency)
    except ValueError:
        return None
