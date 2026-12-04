"""Stockage des fichiers. Local en dev (STORAGE_DIR), interface prête pour S3.

Les fichiers sont rangés par catégorie avec un nom aléatoire :
  covers/<hex>.webp   (public)
  products/<hex>.pdf  (privé : servi seulement via un lien de téléchargement signé)
  kyc/<hex>.jpg       (privé : admin uniquement)
"""

import os
import re
import secrets
from abc import ABC, abstractmethod
from pathlib import Path

from fastapi import HTTPException, UploadFile, status

from app.config import get_settings

CHUNK = 1024 * 1024
KEY_RE = re.compile(r"^(covers|products|kyc)/[a-f0-9]{32}\.[a-z0-9]{1,5}$")

IMAGE_TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
PRODUCT_TYPES = {
    "application/pdf": "pdf",
    "application/zip": "zip",
    "application/x-zip-compressed": "zip",
    "application/epub+zip": "epub",
    "audio/mpeg": "mp3",
    "video/mp4": "mp4",
    "image/jpeg": "jpg",
    "image/png": "png",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
}


def _sniff(head: bytes) -> str | None:
    """Type réel d'après les premiers octets (on ne se fie pas au Content-Type du client)."""
    if head.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "webp"
    if head.startswith(b"%PDF-"):
        return "pdf"
    if head.startswith(b"PK\x03\x04"):
        return "zip"  # zip, epub, docx, xlsx, pptx
    if head.startswith(b"ID3") or head[:2] in (b"\xff\xfb", b"\xff\xf3", b"\xff\xf2"):
        return "mp3"
    if head[4:8] == b"ftyp":
        return "mp4"
    return None


_ZIP_FAMILY = {"zip", "epub", "docx", "xlsx", "pptx"}


class Storage(ABC):
    @abstractmethod
    def write(self, key: str, chunks: list[bytes]) -> None: ...

    @abstractmethod
    def path(self, key: str) -> Path: ...

    @abstractmethod
    def delete(self, key: str) -> None: ...


class LocalStorage(Storage):
    def __init__(self, root: str):
        self.root = Path(root).resolve()

    def path(self, key: str) -> Path:
        if not KEY_RE.match(key):
            raise ValueError("Clé de stockage invalide")
        return self.root / key

    def write(self, key: str, chunks: list[bytes]) -> None:
        p = self.path(key)
        p.parent.mkdir(parents=True, exist_ok=True)
        with open(p, "wb") as fh:
            for c in chunks:
                fh.write(c)

    def delete(self, key: str) -> None:
        try:
            os.remove(self.path(key))
        except (FileNotFoundError, ValueError):
            pass


def get_storage() -> Storage:
    return LocalStorage(get_settings().storage_dir)


async def save_upload(file: UploadFile, category: str, allowed: dict[str, str], max_mb: int) -> tuple[str, int]:
    """Valide (type déclaré + octets réels + taille) puis enregistre. Retourne (clé, taille)."""
    declared = (file.content_type or "").split(";")[0].strip().lower()
    if declared not in allowed:
        raise HTTPException(status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, f"Type de fichier non accepté ({declared or 'inconnu'})")
    expected = allowed[declared]
    limit = max_mb * 1024 * 1024
    chunks: list[bytes] = []
    size = 0
    while True:
        chunk = await file.read(CHUNK)
        if not chunk:
            break
        size += len(chunk)
        if size > limit:
            raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, f"Fichier trop volumineux (max {max_mb} Mo)")
        chunks.append(chunk)
    if size == 0:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Fichier vide")
    real = _sniff(chunks[0][:16])
    ok = real == expected or (expected in _ZIP_FAMILY and real == "zip")
    if not ok:
        raise HTTPException(status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, "Le contenu du fichier ne correspond pas à son type")
    key = f"{category}/{secrets.token_hex(16)}.{expected}"
    get_storage().write(key, chunks)
    return key, size


def safe_display_name(name: str | None, fallback: str) -> str:
    base = os.path.basename(name or "").strip()
    base = re.sub(r"[^\w.\- ()À-ÿ]", "_", base)[:120]
    return base or fallback
