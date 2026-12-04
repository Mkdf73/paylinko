import re
import secrets
import unicodedata


def slugify(text: str, max_len: int = 50) -> str:
    t = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    t = re.sub(r"[^a-zA-Z0-9]+", "-", t).strip("-").lower()
    return t[:max_len].strip("-") or "produit"


def unique_slug(name: str) -> str:
    return f"{slugify(name)}-{secrets.token_hex(3)}"
