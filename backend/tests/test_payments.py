"""Phase 3 : paiement mock, webhook idempotent, statut, téléchargement signé."""

from datetime import timedelta

from sqlalchemy import select

from app.db import SessionLocal
from app.emails import OUTBOX
from app.models import DownloadToken, KycStatus, Payment, Payout, User, WebhookEvent
from app.payments.mock import MockProvider
from app.services.orders import now
from tests.conftest import auth
from tests.files import PDF, product_form

BUYER = {"customer_name": "Jean Kamga", "customer_email": "jean@example.com", "country": "CMR", "operator": "ORANGE_CMR"}


def _product(client, seller, **kw):
    r = product_form(client, auth(seller), **kw)
    assert r.status_code == 201, r.text
    return r.json()


def _pay(client, slug, phone="677112233", **over):
    return client.post("/api/payments", json={"slug": slug, **BUYER, "phone": phone, **over})


def _payment(order_id):
    import uuid

    order_id = uuid.UUID(order_id)
    with SessionLocal() as db:
        return db.scalar(select(Payment).where(Payment.order_id == order_id))


def _webhook(client, ref, status="success", reason=None, signature=None):
    body, headers = MockProvider.build_webhook("deposit", ref, status, reason)
    if signature is not None:
        headers["X-Mock-Signature"] = signature
    return client.post("/api/payments/webhook", content=body, headers=headers)


def test_paiement_complet_et_telechargement(client, seller):
    p = _product(client, seller)
    r = _pay(client, p["slug"])
    assert r.status_code == 201, r.text
    order_id = r.json()["order_id"]
    assert r.json()["status"] == "pending"

    ref = _payment(order_id).provider_ref
    assert _webhook(client, ref).json()["status"] == "processed"

    s = client.get(f"/api/orders/{order_id}/status").json()
    assert s["status"] == "success"
    assert s["phone_masked"] == "+237 6XX XX XX 33"
    assert s["download_url"].startswith("/api/download/")
    assert s["file_name"] == "guide.pdf"

    d = client.get(s["download_url"])
    assert d.status_code == 200
    assert d.content == PDF
    assert "guide.pdf" in d.headers["content-disposition"]
    # Email envoyé avec le lien
    assert any(m["to"] == "jean@example.com" and s["download_url"] in m["body"] for m in OUTBOX)

    # Versement créé : 90 % vendeur, 10 % PayLinko ; KYC non validé -> pending_kyc
    with SessionLocal() as db:
        payout = db.scalar(select(Payout))
        assert (payout.gross_amount, payout.commission_amount, payout.net_amount) == (5000, 500, 4500)
        assert payout.status == "pending_kyc"


def test_webhook_idempotent(client, seller):
    p = _product(client, seller)
    order_id = _pay(client, p["slug"]).json()["order_id"]
    ref = _payment(order_id).provider_ref
    assert _webhook(client, ref).json()["status"] == "processed"
    assert _webhook(client, ref).json()["status"] == "duplicate"
    with SessionLocal() as db:
        assert len(db.scalars(select(WebhookEvent)).all()) == 1
        assert len(db.scalars(select(Payout)).all()) == 1
        assert len(db.scalars(select(DownloadToken)).all()) == 1


def test_webhook_signature_invalide(client, seller):
    p = _product(client, seller)
    order_id = _pay(client, p["slug"], phone="677112299").json()["order_id"]  # reste en attente
    ref = _payment(order_id).provider_ref
    assert _webhook(client, ref, signature="faux").status_code == 401
    assert client.get(f"/api/orders/{order_id}/status").json()["status"] == "pending"


def test_webhook_menteur_ne_valide_pas(client, seller):
    """Un webhook signé qui dit 'success' est revérifié côté serveur : l'agrégateur dit 'pending'."""
    p = _product(client, seller)
    order_id = _pay(client, p["slug"], phone="677112299").json()["order_id"]
    ref = _payment(order_id).provider_ref
    _webhook(client, ref, "success")
    s = client.get(f"/api/orders/{order_id}/status").json()
    assert s["status"] == "pending"
    assert s["download_url"] is None


def test_paiement_echoue(client, seller):
    p = _product(client, seller)
    order_id = _pay(client, p["slug"], phone="677112200").json()["order_id"]
    s = client.get(f"/api/orders/{order_id}/status").json()
    assert s["status"] == "failed"
    assert s["failure_reason"]
    assert s["download_url"] is None
    with SessionLocal() as db:
        assert db.scalars(select(Payout)).all() == []


def test_statut_sans_webhook_par_requete_serveur(client, seller):
    p = _product(client, seller)
    order_id = _pay(client, p["slug"]).json()["order_id"]
    assert client.get(f"/api/orders/{order_id}/status").json()["status"] == "success"


def test_lien_expire_et_renouvellement(client, seller):
    p = _product(client, seller)
    order_id = _pay(client, p["slug"]).json()["order_id"]
    url = client.get(f"/api/orders/{order_id}/status").json()["download_url"]
    with SessionLocal() as db:
        tok = db.scalar(select(DownloadToken))
        tok.expires_at = now() - timedelta(minutes=1)
        db.commit()
    assert client.get(url).status_code == 410
    assert client.get(f"/api/orders/{order_id}/status").json()["download_url"] is None
    renewed = client.post(f"/api/orders/{order_id}/download-link").json()
    assert renewed["download_url"] and renewed["download_url"] != url
    assert client.get(renewed["download_url"]).status_code == 200


def test_lien_invalide(client):
    assert client.get("/api/download/nimporte-quoi").status_code == 404


def test_validations_paiement(client, seller):
    p = _product(client, seller)
    assert _pay(client, "inconnu").status_code == 404
    assert _pay(client, p["slug"], country="KEN", operator="MPESA_KEN").status_code == 422  # devise différente
    assert _pay(client, p["slug"], operator="MPESA_KEN").status_code == 422  # opérateur hors pays
    assert _pay(client, p["slug"], phone="12").status_code == 422
    client.patch(f"/api/seller/products/{p['id']}", headers=auth(seller), data={"is_active": "false"})
    assert _pay(client, p["slug"]).status_code == 409


def test_versement_instantane_kyc_valide(client, seller):
    with SessionLocal() as db:
        u = db.scalar(select(User))
        u.kyc_status = KycStatus.APPROVED
        db.commit()
    p = _product(client, seller, price=1999)
    order_id = _pay(client, p["slug"]).json()["order_id"]
    client.get(f"/api/orders/{order_id}/status")
    with SessionLocal() as db:
        payout = db.scalar(select(Payout))
        assert payout.status == "success"
        assert (payout.commission_amount, payout.net_amount) == (200, 1799)  # arrondi au profit de PayLinko
        assert payout.attempts == 1


def test_versement_echoue_apres_3_relances(client):
    from tests.conftest import register

    s = register(client, payout_phone="690000000")  # se termine par 00 -> versement refusé (mock)
    with SessionLocal() as db:
        u = db.scalar(select(User))
        u.kyc_status = KycStatus.APPROVED
        db.commit()
    p = _product(client, s)
    order_id = _pay(client, p["slug"]).json()["order_id"]
    client.get(f"/api/orders/{order_id}/status")
    with SessionLocal() as db:
        payout = db.scalar(select(Payout))
        assert payout.status == "failed"
        assert payout.attempts == 4  # 1 essai + 3 relances
        assert "simulation" in payout.last_error
