"""Petits fichiers valides pour les tests d'upload."""

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
JPG = b"\xff\xd8\xff\xe0" + b"\x00" * 64
PDF = b"%PDF-1.4\n%test\n" + b"0" * 64
EXE = b"MZ\x90\x00" + b"\x00" * 64


def product_form(client, headers, name="Guide e-commerce", price=5000, cover=True, file=True, **extra):
    files = {}
    if cover:
        files["cover"] = ("couverture.png", PNG, "image/png")
    if file:
        files["file"] = ("guide.pdf", PDF, "application/pdf")
    data = {"name": name, "price": str(price), "description": "Un guide complet", **{k: str(v) for k, v in extra.items()}}
    return client.post("/api/seller/products", headers=headers, data=data, files=files)
