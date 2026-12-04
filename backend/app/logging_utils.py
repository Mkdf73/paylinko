"""Journalisation sans données sensibles."""

import logging
import re

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


def get_logger(name: str) -> logging.Logger:
    return logging.getLogger(name)


def mask_phone(phone: str | None) -> str:
    """'237690000021' -> '+237 6XX XX XX 21' (indicatif, 1er chiffre et 2 derniers chiffres conservés)."""
    if not phone:
        return ""
    digits = re.sub(r"\D", "", phone)
    if len(digits) <= 5:
        return "X" * len(digits)
    prefix, rest = digits[:3], digits[3:]
    middle = "X" * (len(rest) - 3)
    groups = re.sub(r"(.{2})(?=.)", r"\1 ", middle)
    return f"+{prefix} {rest[0]}{groups[:2]} {groups[2:].strip()} {rest[-2:]}".replace("  ", " ").strip()


def mask_email(email: str | None) -> str:
    if not email or "@" not in email:
        return ""
    local, domain = email.split("@", 1)
    return f"{local[:1]}***@{domain}"
