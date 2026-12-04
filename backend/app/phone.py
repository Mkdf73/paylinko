import re


def normalize_msisdn(phone: str, prefix: str) -> str:
    """Retourne le numéro au format international sans '+' (ex. 237690000021)."""
    digits = re.sub(r"\D", "", phone or "")
    if digits.startswith("00"):
        digits = digits[2:]
    if not digits.startswith(prefix):
        digits = prefix + digits.lstrip("0")
    return digits


def is_plausible_msisdn(msisdn: str, prefix: str) -> bool:
    national = msisdn[len(prefix):]
    return msisdn.startswith(prefix) and 6 <= len(national) <= 12 and national.isdigit()
