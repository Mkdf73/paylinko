from tests.conftest import auth, register
from tests.files import EXE, PDF, PNG, product_form


def test_create_product_with_files(client, seller):
    r = product_form(client, auth(seller))
    assert r.status_code == 201, r.text
    p = r.json()
    assert p["currency"] == "XAF" and p["price"] == 5000
    assert p["slug"].startswith("guide-e-commerce-")
    assert p["cover_url"].startswith("/api/public/covers/")
    assert p["file_name"] == "guide.pdf" and p["file_size"] == len(PDF)
    # l'image de couverture est publique
    img = client.get(p["cover_url"])
    assert img.status_code == 200 and img.content == PNG


def test_public_product_page(client, seller):
    slug = product_form(client, auth(seller)).json()["slug"]
    r = client.get(f"/api/public/products/{slug}")
    assert r.status_code == 200
    data = r.json()
    assert data["available"] is True and data["seller_name"] == "Awa Diop"
    assert "file_path" not in data  # le chemin du fichier n'est jamais exposé
    assert client.get("/api/public/products/inconnu").status_code == 404


def test_product_without_file_is_not_available(client, seller):
    slug = product_form(client, auth(seller), file=False).json()["slug"]
    assert client.get(f"/api/public/products/{slug}").json()["available"] is False


def test_upload_validation(client, seller):
    h = auth(seller)
    # mauvais type déclaré
    r = client.post("/api/seller/products", headers=h, data={"name": "X produit", "price": "100"}, files={"file": ("a.exe", EXE, "application/octet-stream")})
    assert r.status_code == 415
    # contenu qui ne correspond pas au type déclaré
    r = client.post("/api/seller/products", headers=h, data={"name": "X produit", "price": "100"}, files={"cover": ("a.png", PDF, "image/png")})
    assert r.status_code == 415


def test_upload_too_large(client, seller, monkeypatch):
    from app.config import get_settings

    monkeypatch.setattr(get_settings(), "max_cover_mb", 0)
    r = product_form(client, auth(seller), file=False)
    assert r.status_code == 413


def test_currency_must_match_seller(client, seller):
    r = client.post("/api/seller/products", headers=auth(seller), data={"name": "Produit", "price": "100", "currency": "KES"})
    assert r.status_code == 422


def test_price_must_be_whole_unit_for_decimal_currencies(client):
    tokens = register(client, email="ken@example.com", country="KEN", payout_operator="MPESA_KEN", payout_phone="712345678")
    assert client.post("/api/seller/products", headers=auth(tokens), data={"name": "Ebook", "price": "15050"}).status_code == 422
    r = client.post("/api/seller/products", headers=auth(tokens), data={"name": "Ebook", "price": "15000"})
    assert r.status_code == 201 and r.json()["currency"] == "KES"


def test_update_toggle_and_delete(client, seller):
    h = auth(seller)
    p = product_form(client, h).json()
    r = client.patch(f"/api/seller/products/{p['id']}", headers=h, data={"is_active": "false", "price": "7500"})
    assert r.status_code == 200 and r.json()["is_active"] is False and r.json()["price"] == 7500
    assert client.get(f"/api/public/products/{p['slug']}").json()["available"] is False
    assert client.delete(f"/api/seller/products/{p['id']}", headers=h).status_code == 204
    assert client.get("/api/seller/products", headers=h).json() == []


def test_seller_isolation(client, seller):
    p = product_form(client, auth(seller)).json()
    other = register(client, email="bob@example.com")
    assert client.get("/api/seller/products", headers=auth(other)).json() == []
    assert client.patch(f"/api/seller/products/{p['id']}", headers=auth(other), data={"name": "Pirate"}).status_code == 404
    assert client.delete(f"/api/seller/products/{p['id']}", headers=auth(other)).status_code == 404


def test_cover_path_traversal_refused(client):
    assert client.get("/api/public/covers/..%2F..%2Fetc%2Fpasswd").status_code == 404
