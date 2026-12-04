"""Envoi d'emails. En développement, les emails sont écrits dans les logs (EMAIL_BACKEND=log)."""

import re
from abc import ABC, abstractmethod

from app.logging_utils import get_logger, mask_email

log = get_logger("paylinko.emails")
OUTBOX: list[dict] = []  # utilisé par les tests
_TOKEN_RE = re.compile(r"(/api/download/)[A-Za-z0-9_\-]+")


def redact(text: str) -> str:
    """Les liens de téléchargement sont des secrets : jamais en clair dans les logs."""
    return _TOKEN_RE.sub(r"\1***", text)


class EmailBackend(ABC):
    @abstractmethod
    def send(self, to: str, subject: str, body: str) -> None: ...


class LogEmailBackend(EmailBackend):
    def send(self, to: str, subject: str, body: str) -> None:
        OUTBOX.append({"to": to, "subject": subject, "body": body})
        log.info("EMAIL -> %s | %s\n%s", mask_email(to), subject, redact(body))


def get_email_backend() -> EmailBackend:
    return LogEmailBackend()


def send_email(to: str, subject: str, body: str) -> None:
    get_email_backend().send(to, subject, body)
