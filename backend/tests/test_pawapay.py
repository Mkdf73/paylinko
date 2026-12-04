"""Connecteur pawaPay (API v2) testé contre un faux serveur pawaPay.

Le faux serveur reproduit le comportement documenté (docs.pawapay.io/v2) : statuts d'initiation
ACCEPTED / REJECTED / DUPLICATE_IGNORED, enveloppe FOUND / NOT_FOUND, numéros de test sandbox
(…789 réussi, …039 refusé, …129 reste en cours, …089 destinataire introuvable), et HTTP 500
après enregistrement pour simuler une issue incertaine.
"""

import json
import re
import uuid

import httpx
import pytest
from sqlalchemy import select

from app.config import get_settings
from app.db import SessionLocal
from app.models import KycStatus, Order, Payment, Payout, User
from app.payments import pawapay as pp
from app.services import catalog
from tests.conftest import auth, register
from tests.files import product_form

AMOUNT_RE = re.compile(r"^([0]|([1-9][0-9]{0,17}))([.][0-9]{0,3}[1-9])?$")
MSG_RE = re.compile(r"^[a-zA-Z0-9 ]{4,22}$")

ACTIVE_CONF = {
    "companyName": "PayLinko",
    "signatureConfiguration": {"signedRequestsOnly": False, "signedCallbacks": True},
    "countries": [
        {
            "country": "CMR",
            "displayName": {"en": "Cameroon", "fr": "Cameroun"},
            "prefix": "237",
            "flag": "https://static-content.pawapay.io/country_flags/cmr.svg",
            "providers": [
                {
                    "provider": "MTN_MOMO_CMR",
                    "displayName": "MTN",
                    "nameDisplayedToCustomer": "PAWAPAY",
                    "logo": "",
                    "currencies": [
                        {
                            "currency": "XAF",
                            "displayName": "FCFA",
                            "operationTypes": {
                                "DEPOSIT": {"authType": "PROVIDER_AUTH", "pinPrompt": "AUTOMATIC", "minAmount": "100", "maxAmount": "1000000", "decimalsInAmount": "NONE", "status": "OPERATIONAL"},
                                "PAYOUT": {"minAmount": "100", "maxAmount": "1000000", "decimalsInAmount": "NONE", "status": "OPERATIONAL"},
                            },
                        }
                    ],
                },
                {
                    "provider": "ORANGE_CMR",
                    "displayName": "Orange",
                    "nameDisplayedToCustomer": "PAWAPAY",
                    "logo": "",
                    "currencies": [{"currency": "XAF", "displayName": "FCFA", "operationTypes": {"DEPOSIT": {"authType": "PROVIDER_AUTH", "minAmount": "100", "maxAmount": "1000000", "decimalsInAmount": "NONE", "status": "CLOSED"}}}],
                },
            ],
        },
        {
            "country": "SEN",
            "displayName": {"en": "Senegal", "fr": "Sénégal"},
            "prefix": "221",
            "flag": "",
            "providers": [
                {
                    "provider": "WAVE_SEN",
                    "displayName": "Wave",
                    "nameDisplayedToCustomer": "PAWAPAY",
                    "logo": "",
                    "currencies": [
                        {
                            "currency": "XOF",
                            "displayName": "CFA",
                            "operationTypes": {
                                "DEPOSIT": {"authType": "REDIRECT_AUTH", "minAmount": "100", "maxAmount": "2000000", "decimalsInAmount": "NONE", "status": "OPERATIONAL"},
                                "PAYOUT": {"minAmount": "100", "maxAmount": "2000000", "decimalsInAmount": "NONE", "status": "OPERATIONAL"},
                            },
                        }
                    ],
                }
            ],
        },
        {
            "country": "BFA",
            "displayName": {"en": "Burkina Faso", "fr": "Burkina Faso"},
            "prefix": "226",
            "flag": "",
            "providers": [
                {
                    "provider": "ORANGE_BFA",
                    "displayName": "Orange",
                    "nameDisplayedToCustomer": "PAWAPAY",
                    "logo": "",
                    "currencies": [{"currency": "XOF", "displayName": "CFA", "operationTypes": {"DEPOSIT": {"authType": "PREAUTH", "minAmount": "100", "maxAmount": "1000000", "decimalsInAmount": "NONE", "status": "OPERATIONAL"}, "PAYOUT": {"decimalsInAmount": "NONE", "status": "OPERATIONAL"}}}],
                }
            ],
        },
    ],
}


class FakePawaPay:
    """Faux serveur pawaPay : mémorise les opérations reçues et répond comme la doc v2."""

    def __init__(self):
        self.deposits: dict[str, dict] = {}
        self.payouts: dict[str, dict] = {}
        self.requests: list[tuple[str, str, dict | None]] = []
        self.fail_next_post_with_500 = False
        self.complete_pending = False

    def handler(self, request: httpx.Request) -> httpx.Response:
        assert request.headers["authorization"] == "Bearer test-token"
        body = json.loads(request.content) if request.content else None
        self.requests.append((request.method, request.url.path, body))
        path = request.url.path
        if path == "/v2/active-conf":
            return httpx.Response(200, json=ACTIVE_CONF)
        if request.method == "POST" and path in ("/v2/deposits", "/v2/payouts"):
            kind = "deposit" if path == "/v2/deposits" else "payout"
            store = self.deposits if kind == "deposit" else self.payouts
            ref = body[f"{kind}Id"]
            uuid.UUID(ref, version=4)
            assert AMOUNT_RE.match(body["amount"]), body["amount"]
            assert MSG_RE.match(body["customerMessage"]), body["customerMessage"]
            if ref in store:
                return httpx.Response(200, json={f"{kind}Id": ref, "status": "DUPLICATE_IGNORED", "created": "2026-01-01T00:00:00Z"})
            account = (body.get("payer") or body.get("recipient"))["accountDetails"]
            if not account["phoneNumber"].isdigit():
                return httpx.Response(200, json={f"{kind}Id": ref, "status": "REJECTED", "failureReason": {"failureCode": "INVALID_PHONE_NUMBER", "failureMessage": "invalid"}})
            store[ref] = body
            if self.fail_next_post_with_500:
                self.fail_next_post_with_500 = False
                return httpx.Response(500, json={"failureReason": {"failureCode": "UNKNOWN_ERROR", "failureMessage": "boom"}})
            return httpx.Response(200, json={f"{kind}Id": ref, "status": "ACCEPTED", "created": "2026-01-01T00:00:00Z"})
        m = re.match(r"^/v2/(deposits|payouts)/([\w-]+)$", path)
        if request.method == "GET" and m:
            kind = m.group(1)[:-1]
            store = self.deposits if kind == "deposit" else self.payouts
            body = store.get(m.group(2))
            if body is None:
                return httpx.Response(200, json={"status": "NOT_FOUND"})
            return httpx.Response(200, json={"status": "FOUND", "data": self._data(kind, body)})
        return httpx.Response(404, json={"failureReason": {"failureCode": "NOT_FOUND"}})

    def _data(self, kind: str, body: dict) -> dict:
        account = (body.get("payer") or body.get("recipient"))["accountDetails"]
        phone = account["phoneNumber"]
        d = {f"{kind}Id": body[f"{kind}Id"], "amount": body["amount"], "currency": body["currency"], "country": "CMR", "created": "2026-01-01T00:00:00Z"}
        if account["provider"] == "WAVE_SEN":
            d.update(status="PROCESSING", nextStep="REDIRECT_TO_AUTH_URL", authorizationUrl="https://pay.wave.com/c/abc")
        elif phone.endswith("789") or self.complete_pending:
            d["status"] = "COMPLETED"
        elif phone.endswith("039"):
            d.update(status="FAILED", failureReason={"failureCode": "PAYMENT_NOT_APPROVED", "failureMessage": "not approved"})
        elif phone.endswith("089"):
            d.update(status="FAILED", failureReason={"failureCode": "RECIPIENT_NOT_FOUND", "failureMessage": "not found"})
        else:
            d["status"] = "PROCESSING"
        return d


@pytest.fixture
def fake(monkeypatch):
    server = FakePawaPay()
    provider = pp.PawaPayProvider(client=httpx.Client(transport=httpx.MockTransport(server.handler), base_url="https://api.sandbox.pawapay.io", headers={"Authorization": "Bearer test-token"}))
    for mod in ("app.services.orders", "app.services.payouts", "app.services.catalog", "app.routers.payments", "app.tasks"):
        monkeypatch.setattr(f"{mod}.get_provider", lambda: provider)
    catalog.clear_cache()
    yield server
    catalog.clear_cache()


def _approved_seller(client, **over):
    tokens = register(client, payout_operator="MTN_MOMO_CMR", payout_phone="653456789", **over)
    with SessionLocal() as db:
        u = db.scalar(select(User))
        u.kyc_status = KycStatus.APPROVED
        db.commit()
    return auth(tokens)


def _buy(client, slug, phone, operator="MTN_MOMO_CMR", country="CMR"):
    r = client.post("/api/payments", json={"slug": slug, "customer_name": "Jean Kamga", "customer_email": "jean@example.com", "country": country, "operator": operator, "phone": phone})
    assert r.status_code == 201, r.text
    return r.json()["order_id"]


# ---------------------------------------------------------------- unités


def test_format_montant_et_message():
    assert pp.format_amount(5000, "XAF") == "5000"
    assert pp.format_amount(15050, "KES") == "150.5"
    assert pp.format_amount(15000, "KES") == "150"
    assert pp.format_amount(15055, "KES") == "150.55"
    assert pp.customer_message("Guide : réussir l'e-commerce !") == "Guide reussir l e comm"
    assert pp.customer_message("€") == "PayLinko achat"


# Exemple officiel « Signatures in callbacks » (docs.pawapay.io/v2/docs/signatures), signé avec la clé de test publiée.
DOC_KEY = "-----BEGIN PUBLIC KEY-----\nMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAECiqUepzmYGW8ES6M3I0vAeNOoUlz\nwKHpI8e/zbmwVmEbAKtdEmkM79RHIQi6swBp7lXG3Est7n/G4KUIP1CS/w==\n-----END PUBLIC KEY-----\n"
DOC_HEADERS = {
    "Content-Type": "application/json",
    "Content-Digest": "sha-512=:vSt4QyL3cS3F2wVDJqE1UdxWqBD6qF3kL30ASnmkfLqaKtfO/cBx2IZ/4bzAFxlu95C6IbNtD6irWDEKQ0RNXw==:",
    "Signature-Date": "2024-05-02T16:45:51.131905012Z",
    "Signature": "sig-pp=:MEQCIGHhbTIStsNIgEXDnHT6Y3eg8VJpTTeLBSTQeVObOp/UAiBvhKXP39q+gXaGB0bYGz7KacOtG8mWyaZXgYOk5gfq6w==:",
    "Signature-Input": 'sig-pp=("@method" "@authority" "@path" "signature-date" "content-digest" "content-type");alg="ecdsa-p256-sha256";keyid="HTTP_EC_P256_KEY:1";created=1714668351;expires=1714668411',
}
DOC_BODY = (
    '{\n  "amount" : "15",\n  "country" : "ZMB",\n  "created" : "2024-05-02T16:45:21Z",\n  "currency" : "ZMW",\n  "customerMessage" : "Signed deposit",\n'
    '  "depositId" : "4985d482-454d-4ebc-abc9-ad525eef21b6",\n  "payer" : {\n    "accountDetails" : {\n      "phoneNumber" : "260763456789",\n'
    '      "provider" : "MTN_MOMO_ZMB"\n    },\n    "type" : "MMO"\n  },\n  "providerTransactionId" : "ABC123",\n  "status" : "COMPLETED"\n}'
).encode()


def test_signature_callback_exemple_officiel():
    keys = {"HTTP_EC_P256_KEY:1": DOC_KEY}
    url = "https://example.com/callback"
    assert pp.verify_callback_signature("POST", url, DOC_HEADERS, DOC_BODY, keys, now=1714668360)
    # corps modifié, signature expirée, mauvaise URL, clé inconnue : refusés
    assert not pp.verify_callback_signature("POST", url, DOC_HEADERS, DOC_BODY.replace(b'"15"', b'"16"'), keys, now=1714668360)
    assert not pp.verify_callback_signature("POST", url, DOC_HEADERS, DOC_BODY, keys)
    assert not pp.verify_callback_signature("POST", "https://example.com/autre", DOC_HEADERS, DOC_BODY, keys, now=1714668360)
    assert not pp.verify_callback_signature("POST", url, DOC_HEADERS, DOC_BODY, {"autre": DOC_KEY}, now=1714668360)


# ---------------------------------------------------------------- configuration


def test_configuration_active(client, fake):
    countries = {c["code"]: c for c in client.get("/api/config/countries").json()}
    cmr = countries["CMR"]
    assert cmr["name"] == "Cameroun" and cmr["currency"] == "XAF" and cmr["prefix"] == "237"
    ops = {o["code"]: o for o in cmr["operators"]}
    assert ops["MTN_MOMO_CMR"]["deposits"] and ops["MTN_MOMO_CMR"]["payouts"]
    assert not ops["ORANGE_CMR"]["deposits"]  # fermé (CLOSED)
    assert not {o["code"]: o for o in countries["BFA"]["operators"]}["ORANGE_BFA"]["deposits"]  # PREAUTH non pris en charge


# ---------------------------------------------------------------- encaissements et versements


def test_achat_et_versement_pawapay(client, fake):
    h = _approved_seller(client)
    p = product_form(client, h, price=5000).json()
    oid = _buy(client, p["slug"], "653456789")
    method, path, body = next(r for r in fake.requests if r[1] == "/v2/deposits")
    assert body["depositId"] == oid and body["amount"] == "5000" and body["currency"] == "XAF"
    assert body["payer"] == {"type": "MMO", "accountDetails": {"phoneNumber": "237653456789", "provider": "MTN_MOMO_CMR"}}
    assert "successfulUrl" not in body
    st = client.get(f"/api/orders/{oid}/status").json()
    assert st["status"] == "success" and st["download_url"]
    # versement de 90 % parti chez pawaPay et confirmé
    assert len(fake.payouts) == 1
    sent = next(iter(fake.payouts.values()))
    assert sent["amount"] == "4500" and sent["recipient"]["accountDetails"] == {"phoneNumber": "237653456789", "provider": "MTN_MOMO_CMR"}
    with SessionLocal() as db:
        po = db.scalar(select(Payout))
        assert po.status == "success" and po.provider_ref == sent["payoutId"]


def test_paiement_refuse_message_francais(client, fake):
    h = _approved_seller(client)
    p = product_form(client, h).json()
    oid = _buy(client, p["slug"], "653456039")
    st = client.get(f"/api/orders/{oid}/status").json()
    assert st["status"] == "failed" and "PIN" in st["failure_reason"]
    assert not fake.payouts


def test_initiation_incertaine_sans_doublon(client, fake):
    """HTTP 500 après enregistrement : on relit le statut avec le même depositId, sans réinitier."""
    h = _approved_seller(client)
    p = product_form(client, h).json()
    fake.fail_next_post_with_500 = True
    oid = _buy(client, p["slug"], "653456789")
    assert len(fake.deposits) == 1 and oid in fake.deposits
    assert client.get(f"/api/orders/{oid}/status").json()["status"] == "success"
    assert [r[1] for r in fake.requests].count("/v2/deposits") == 1


def test_versement_incertain_verifie_avant_relance(client, fake):
    h = _approved_seller(client)
    p = product_form(client, h).json()
    oid = _buy(client, p["slug"], "653456129")  # reste en cours côté client
    fake.fail_next_post_with_500 = True  # concernera le POST /v2/payouts
    fake.complete_pending = True
    client.get(f"/api/orders/{oid}/status")
    assert len(fake.payouts) == 1  # un seul versement malgré l'erreur 500
    with SessionLocal() as db:
        assert db.scalar(select(Payout)).status == "success"


def test_versement_refuse_puis_relances(client, fake):
    h = auth(register(client, payout_operator="MTN_MOMO_CMR", payout_phone="653456089"))
    with SessionLocal() as db:
        db.scalar(select(User)).kyc_status = KycStatus.APPROVED
        db.commit()
    p = product_form(client, h).json()
    oid = _buy(client, p["slug"], "653456789")
    client.get(f"/api/orders/{oid}/status")
    with SessionLocal() as db:
        po = db.scalar(select(Payout))
        assert po.status == "failed" and po.attempts == 4 and "opérateur choisi" in po.last_error
    assert len(fake.payouts) == 4  # 1 essai + 3 relances, chacune avec son propre payoutId


def test_callback_pawapay_relit_le_statut(client, fake):
    h = _approved_seller(client)
    p = product_form(client, h).json()
    oid = _buy(client, p["slug"], "653456789")
    cb = {"depositId": oid, "status": "COMPLETED", "amount": "5000", "currency": "XAF", "country": "CMR"}
    r = client.post("/api/payments/webhook", content=json.dumps(cb))
    assert r.json() == {"status": "processed"}
    assert client.post("/api/payments/webhook", content=json.dumps(cb)).json() == {"status": "duplicate"}
    with SessionLocal() as db:
        assert db.get(Order, uuid.UUID(oid)).status == "success"
    # callback inconnu (remboursement) : accusé de réception sans erreur
    assert client.post("/api/payments/webhook", content=json.dumps({"refundId": str(uuid.uuid4()), "status": "COMPLETED"})).status_code == 200


def test_callback_faux_statut_sans_effet(client, fake):
    """Un callback « COMPLETED » forgé ne suffit pas : pawaPay dit PROCESSING, la commande reste en attente."""
    h = _approved_seller(client)
    p = product_form(client, h).json()
    oid = _buy(client, p["slug"], "653456129")
    client.post("/api/payments/webhook", content=json.dumps({"depositId": oid, "status": "COMPLETED"}))
    with SessionLocal() as db:
        assert db.get(Order, uuid.UUID(oid)).status == "pending"


def test_callback_signature_obligatoire(client, fake, monkeypatch):
    monkeypatch.setattr(get_settings(), "pawapay_verify_signatures", True)
    monkeypatch.setattr(get_settings(), "pawapay_callback_url", "https://api.paylinko.app/api/payments/webhook")
    fake_keys = {"HTTP_EC_P256_KEY:1": DOC_KEY}
    monkeypatch.setattr(pp.PawaPayProvider, "_public_keys", lambda self, key_id: fake_keys)
    r = client.post("/api/payments/webhook", content=json.dumps({"depositId": str(uuid.uuid4()), "status": "COMPLETED"}))
    assert r.status_code == 401


def test_confirmation_tardive_apres_expiration(client, fake):
    from datetime import timedelta

    h = _approved_seller(client)
    p = product_form(client, h).json()
    oid = _buy(client, p["slug"], "653456129")
    with SessionLocal() as db:
        o = db.get(Order, uuid.UUID(oid))
        o.created_at = o.created_at - timedelta(minutes=20)
        db.commit()
    st = client.get(f"/api/orders/{oid}/status").json()
    assert st["status"] == "failed" and "Délai" in st["failure_reason"]
    with SessionLocal() as db:
        assert db.scalar(select(Payment)).status == "expired"
        db.scalar(select(Payment)).last_checked_at = None
        db.commit()
    # pawaPay confirme finalement l'encaissement (callback) : le client est livré
    fake.complete_pending = True
    client.post("/api/payments/webhook", content=json.dumps({"depositId": oid, "status": "COMPLETED"}))
    st = client.get(f"/api/orders/{oid}/status").json()
    assert st["status"] == "success" and st["download_url"] and st["failure_reason"] is None


def test_wave_par_redirection(client, fake):
    tokens = register(client, country="SEN", payout_operator="WAVE_SEN", payout_phone="771234567")
    h = auth(tokens)
    p = product_form(client, h, price=3000).json()
    oid = _buy(client, p["slug"], "771234567", operator="WAVE_SEN", country="SEN")
    body = next(r[2] for r in fake.requests if r[1] == "/v2/deposits")
    assert body["successfulUrl"].endswith(f"/commande/{oid}") and body["failedUrl"] == body["successfulUrl"]
    st = client.get(f"/api/orders/{oid}/status").json()
    assert st["status"] == "pending" and st["authorization_url"] == "https://pay.wave.com/c/abc"
