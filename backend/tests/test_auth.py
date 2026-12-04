from app.models import Role, User
from app.db import SessionLocal
from app.security import create_access_token, hash_password
from tests.conftest import SELLER, auth, register


def test_register_returns_tokens_and_normalizes_phone(client):
    data = register(client)
    assert data["access_token"] and data["refresh_token"]
    user = data["user"]
    assert user["role"] == "seller"
    assert user["currency"] == "XAF"
    assert user["payout_phone"] == "237690000021"
    assert user["kyc_status"] == "none"
    assert "password" not in str(user)


def test_register_duplicate_email_case_insensitive(client):
    register(client)
    r = client.post("/api/auth/register", json={**SELLER, "email": "AWA@example.com"})
    assert r.status_code == 409


def test_register_rejects_unknown_country_or_operator(client):
    assert client.post("/api/auth/register", json={**SELLER, "country": "FRA"}).status_code == 422
    assert client.post("/api/auth/register", json={**SELLER, "payout_operator": "ORANGE_SEN"}).status_code == 422


def test_register_rejects_short_password(client):
    assert client.post("/api/auth/register", json={**SELLER, "password": "court"}).status_code == 422


def test_login_ok_and_wrong_password(client):
    register(client)
    ok = client.post("/api/auth/login", json={"email": SELLER["email"], "password": SELLER["password"]})
    assert ok.status_code == 200
    bad = client.post("/api/auth/login", json={"email": SELLER["email"], "password": "mauvais-mdp"})
    assert bad.status_code == 401


def test_me_requires_token(client):
    assert client.get("/api/me").status_code == 401
    assert client.get("/api/me", headers={"Authorization": "Bearer nimporte"}).status_code == 401


def test_me_and_update(client, seller):
    r = client.get("/api/me", headers=auth(seller))
    assert r.status_code == 200 and r.json()["email"] == SELLER["email"]
    r = client.patch("/api/me", headers=auth(seller), json={"full_name": "Awa D.", "country": "SEN", "payout_operator": "WAVE_SEN", "payout_phone": "+221 77 000 00 11", "current_password": SELLER["password"]})
    assert r.status_code == 200, r.text
    assert r.json()["currency"] == "XOF" and r.json()["payout_phone"] == "221770000011"


def test_refresh_flow_and_type_check(client, seller):
    r = client.post("/api/auth/refresh", json={"refresh_token": seller["refresh_token"]})
    assert r.status_code == 200
    new = r.json()
    assert client.get("/api/me", headers=auth(new)).status_code == 200
    # un access token ne peut pas servir de refresh token (et inversement)
    assert client.post("/api/auth/refresh", json={"refresh_token": seller["access_token"]}).status_code == 401
    assert client.get("/api/me", headers={"Authorization": f"Bearer {seller['refresh_token']}"}).status_code == 401


def test_blocked_user_cannot_login_or_use_token(client, seller):
    with SessionLocal() as db:
        u = db.query(User).one()
        u.is_blocked = True
        db.commit()
    assert client.post("/api/auth/login", json={"email": SELLER["email"], "password": SELLER["password"]}).status_code == 403
    assert client.get("/api/me", headers=auth(seller)).status_code == 403


def test_role_guards(client, seller):
    with SessionLocal() as db:
        admin = User(full_name="Admin", email="admin@x.io", password_hash=hash_password("adminadmin"), country="CMR", currency="XAF", role=Role.ADMIN)
        db.add(admin)
        db.commit()
        token = create_access_token(admin.id, admin.role)
    assert client.get("/api/me", headers={"Authorization": f"Bearer {token}"}).json()["role"] == "admin"


def test_rate_limit_on_login(client, monkeypatch):
    from app import ratelimit
    from app.config import get_settings

    monkeypatch.setattr(get_settings(), "rate_limit_enabled", True)
    ratelimit.reset()
    codes = [client.post("/api/auth/login", json={"email": "x@y.io", "password": "zzzzzzzz"}).status_code for _ in range(12)]
    assert codes[-1] == 429 and 401 in codes


def test_countries_from_provider(client):
    r = client.get("/api/config/countries")
    assert r.status_code == 200
    cmr = next(c for c in r.json() if c["code"] == "CMR")
    assert cmr["currency"] == "XAF" and cmr["currency_exponent"] == 0
    assert any(o["code"] == "MTN_MOMO_CMR" for o in cmr["operators"])
