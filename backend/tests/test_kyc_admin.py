"""Phase 5 : profil, KYC, administration (validation, versements échoués, blocage)."""

from sqlalchemy import select

from app.db import SessionLocal
from app.models import Payout, Role, User
from app.security import hash_password
from tests.conftest import auth, register
from tests.files import EXE, JPG, PNG, product_form

BUYER = {"customer_name": "Jean Kamga", "customer_email": "jean@example.com", "country": "CMR", "operator": "ORANGE_CMR"}


def _admin(client) -> dict:
    with SessionLocal() as db:
        db.add(User(full_name="Admin", email="admin@paylinko.app", password_hash=hash_password("adminpass123"), country="CMR", currency="XAF", role=Role.ADMIN))
        db.commit()
    r = client.post("/api/auth/login", json={"email": "admin@paylinko.app", "password": "adminpass123"})
    assert r.status_code == 200, r.text
    return auth(r.json())


def _kyc_files(selfie=JPG):
    return {"id_front": ("recto.png", PNG, "image/png"), "id_back": ("verso.jpg", JPG, "image/jpeg"), "selfie": ("selfie.jpg", selfie, "image/jpeg")}


def _sell(client, headers, price=5000):
    p = product_form(client, headers, price=price).json()
    oid = client.post("/api/payments", json={"slug": p["slug"], **BUYER, "phone": "677112233"}).json()["order_id"]
    client.get(f"/api/orders/{oid}/status")
    return oid


def _seller_id(client, h):
    return client.get("/api/me", headers=h).json()["id"]


def test_envoi_kyc(client, seller):
    h = auth(seller)
    r = client.post("/api/me/kyc", headers=h, files=_kyc_files())
    assert r.status_code == 200, r.text
    assert r.json()["kyc_status"] == "pending"
    docs = client.get("/api/me/kyc", headers=h).json()
    assert {d["kind"] for d in docs} == {"id_front", "id_back", "selfie"}
    # renvoi : remplace les anciens documents
    client.post("/api/me/kyc", headers=h, files=_kyc_files())
    assert len(client.get("/api/me/kyc", headers=h).json()) == 3


def test_kyc_refuse_fichier_non_image(client, seller):
    h = auth(seller)
    r = client.post("/api/me/kyc", headers=h, files={**_kyc_files(), "selfie": ("selfie.jpg", EXE, "image/jpeg")})
    assert r.status_code in (415, 422)
    assert client.get("/api/me", headers=h).json()["kyc_status"] == "none"
    assert client.post("/api/me/kyc", headers=h, files={"id_front": ("a.png", PNG, "image/png")}).status_code == 422


def test_validation_kyc_libere_les_versements(client, seller):
    h = auth(seller)
    _sell(client, h)
    with SessionLocal() as db:
        assert db.scalar(select(Payout)).status == "pending_kyc"
    client.post("/api/me/kyc", headers=h, files=_kyc_files())
    ah = _admin(client)
    pending = client.get("/api/admin/kyc", headers=ah).json()
    assert len(pending) == 1 and len(pending[0]["documents"]) == 3
    doc = client.get(f"/api/admin/kyc/documents/{pending[0]['documents'][0]['id']}", headers=ah)
    assert doc.status_code == 200 and doc.headers["cache-control"] == "private, no-store"
    r = client.post(f"/api/admin/kyc/{_seller_id(client, h)}/approve", headers=ah)
    assert r.json()["kyc_status"] == "approved"
    with SessionLocal() as db:
        p = db.scalar(select(Payout))
        assert p.status == "success" and p.net_amount == 4500
    assert client.post("/api/me/kyc", headers=h, files=_kyc_files()).status_code == 409


def test_refus_kyc_avec_motif(client, seller):
    h = auth(seller)
    client.post("/api/me/kyc", headers=h, files=_kyc_files())
    ah = _admin(client)
    r = client.post(f"/api/admin/kyc/{_seller_id(client, h)}/reject", headers=ah, json={"note": "Photo floue"})
    assert r.json()["kyc_status"] == "rejected" and r.json()["kyc_note"] == "Photo floue"
    assert client.post(f"/api/admin/kyc/{_seller_id(client, h)}/approve", headers=ah).status_code == 409


def test_versement_echoue_visible_et_relance(client):
    s = register(client, payout_phone="690000000")  # mock : versement refusé
    h = auth(s)
    client.post("/api/me/kyc", headers=h, files=_kyc_files())
    ah = _admin(client)
    _sell(client, h)
    client.post(f"/api/admin/kyc/{_seller_id(client, h)}/approve", headers=ah)
    failed = client.get("/api/admin/payouts?status=failed", headers=ah).json()
    assert failed["total"] == 1
    item = failed["items"][0]
    assert item["attempts"] == 4 and item["seller_email"] == "awa@example.com"
    # Le vendeur corrige son numéro (mot de passe obligatoire), l'admin relance.
    assert client.patch("/api/me", headers=h, json={"payout_phone": "690000021"}).status_code == 403
    assert client.patch("/api/me", headers=h, json={"payout_phone": "690000021", "current_password": "motdepasse123"}).status_code == 200
    r = client.post(f"/api/admin/payouts/{item['id']}/retry", headers=ah)
    assert r.status_code == 200 and r.json()["status"] == "success"
    assert client.post(f"/api/admin/payouts/{item['id']}/retry", headers=ah).status_code == 409


def test_overview_commission_et_transactions(client, seller):
    h = auth(seller)
    _sell(client, h, 5000)
    _sell(client, h, 1999)
    ah = _admin(client)
    o = client.get("/api/admin/overview", headers=ah).json()
    assert o["volume_today"] == [{"currency": "XAF", "amount": 6999}]
    assert o["commission_today"] == [{"currency": "XAF", "amount": 700}]  # 500 + 200 (arrondi au profit de PayLinko)
    assert o["sales_today"] == 2 and o["total_sellers"] == 1
    t = client.get("/api/admin/transactions?q=awa", headers=ah).json()
    assert t["total"] == 2 and t["items"][0]["seller_name"] == "Awa Diop"
    assert {i["commission_amount"] for i in t["items"]} == {500, 200}


def test_blocage_compte(client, seller):
    h = auth(seller)
    p = product_form(client, h).json()
    ah = _admin(client)
    uid = _seller_id(client, h)
    assert client.post(f"/api/admin/users/{uid}/block", headers=ah).json()["is_blocked"] is True
    assert client.get("/api/me", headers=h).status_code == 403
    assert client.post("/api/auth/login", json={"email": "awa@example.com", "password": "motdepasse123"}).status_code == 403
    assert client.get(f"/api/public/products/{p['slug']}").json()["available"] is False
    users = client.get("/api/admin/users", headers=ah).json()
    assert users["items"][0]["products_count"] == 1
    client.post(f"/api/admin/users/{uid}/unblock", headers=ah)
    assert client.get("/api/me", headers=h).status_code == 200


def test_routes_admin_interdites_aux_vendeurs(client, seller):
    h = auth(seller)
    for path in ("/api/admin/overview", "/api/admin/kyc", "/api/admin/payouts", "/api/admin/transactions", "/api/admin/users"):
        assert client.get(path, headers=h).status_code == 403


def test_profil_et_mot_de_passe(client, seller):
    h = auth(seller)
    assert client.patch("/api/me", headers=h, json={"full_name": "Awa D."}).json()["full_name"] == "Awa D."
    product_form(client, h)
    r = client.patch("/api/me", headers=h, json={"country": "KEN", "payout_operator": "MPESA_KEN", "payout_phone": "712345678", "current_password": "motdepasse123"})
    assert r.status_code == 409  # produits en XAF
    assert client.post("/api/me/password", headers=h, json={"current_password": "faux", "new_password": "nouveaumdp1"}).status_code == 403
    assert client.post("/api/me/password", headers=h, json={"current_password": "motdepasse123", "new_password": "nouveaumdp1"}).status_code == 204
    assert client.post("/api/auth/login", json={"email": "awa@example.com", "password": "nouveaumdp1"}).status_code == 200
