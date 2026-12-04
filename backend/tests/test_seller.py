"""Phase 4 : ventes, export CSV, versements, statistiques ; isolation entre vendeurs."""

from sqlalchemy import select

from app.db import SessionLocal
from app.models import KycStatus, User
from tests.conftest import auth, register
from tests.files import product_form

BUYER = {"customer_name": "Jean Kamga", "customer_email": "jean@example.com", "country": "CMR", "operator": "ORANGE_CMR"}


def _approve_all():
    with SessionLocal() as db:
        for u in db.scalars(select(User)):
            u.kyc_status = KycStatus.APPROVED
        db.commit()


def _sell(client, headers, price=5000, phone="677112233", name="Guide"):
    p = product_form(client, headers, name=name, price=price).json()
    oid = client.post("/api/payments", json={"slug": p["slug"], **BUYER, "phone": phone}).json()["order_id"]
    client.get(f"/api/orders/{oid}/status")
    return p, oid


def test_ventes_filtres_pagination(client, seller):
    _approve_all()
    h = auth(seller)
    _sell(client, h, 5000)
    _sell(client, h, 2000, phone="677112200", name="Pack")  # échoue
    r = client.get("/api/seller/sales", headers=h).json()
    assert r["total"] == 2
    ok = client.get("/api/seller/sales?status=success", headers=h).json()
    assert ok["total"] == 1 and ok["items"][0]["net_amount"] == 4500
    assert ok["items"][0]["phone_masked"] == "+237 6XX XX XX 33"
    assert client.get("/api/seller/sales?status=failed", headers=h).json()["items"][0]["net_amount"] is None
    assert client.get("/api/seller/sales?q=pack", headers=h).json()["total"] == 1
    assert client.get("/api/seller/sales?page_size=1&page=2", headers=h).json()["items"][0]
    assert client.get("/api/seller/sales?period=today", headers=h).json()["total"] == 2
    assert client.get("/api/seller/sales?period=bad", headers=h).status_code == 422


def test_export_csv(client, seller):
    h = auth(seller)
    _sell(client, h, 5000)
    r = client.get("/api/seller/sales/export", headers=h)
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/csv")
    text = r.content.decode("utf-8-sig")
    lines = text.strip().splitlines()
    assert lines[0].startswith("Référence;Date;Produit")
    assert ";5000;4500;XAF;Succès" in lines[1]
    assert "677112233" not in text  # numéro masqué


def test_versements_et_stats(client, seller):
    _approve_all()
    h = auth(seller)
    _sell(client, h, 5000)
    _sell(client, h, 1999)
    payouts = client.get("/api/seller/payouts", headers=h).json()
    assert payouts["total"] == 2
    assert {p["net_amount"] for p in payouts["items"]} == {4500, 1799}
    assert all(p["status"] == "success" for p in payouts["items"])
    s = client.get("/api/seller/stats", headers=h).json()
    assert s["total_earned"] == 6299 == s["earned_today"] == s["earned_month"]
    assert s["sales_success"] == 2 and s["sales_pending"] == 0
    assert s["active_products"] == 2
    assert len(s["last_7_days"]) == 7 and s["last_7_days"][-1]["amount"] == 6299
    assert len(s["last_12_months"]) == 12 and s["last_12_months"][-1]["amount"] == 6299
    assert len(s["recent_sales"]) == 2


def test_kyc_en_attente_dans_les_stats(client, seller):
    h = auth(seller)
    _sell(client, h, 5000)
    s = client.get("/api/seller/stats", headers=h).json()
    assert s["pending_kyc_amount"] == 4500 and s["total_earned"] == 0
    assert client.get("/api/seller/payouts?status=pending_kyc", headers=h).json()["total"] == 1


def test_isolation_vendeurs(client, seller):
    _sell(client, auth(seller), 5000)
    other = register(client, email="autre@example.com")
    h2 = auth(other)
    assert client.get("/api/seller/sales", headers=h2).json()["total"] == 0
    assert client.get("/api/seller/payouts", headers=h2).json()["total"] == 0
    assert client.get("/api/seller/stats", headers=h2).json()["sales_success"] == 0
    assert "Jean" not in client.get("/api/seller/sales/export", headers=h2).content.decode("utf-8-sig")
    assert client.get("/api/seller/sales").status_code == 401
