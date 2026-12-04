"""Calculs d'argent — uniquement des ENTIERS, jamais de float.

Les montants sont stockés en unité mineure de la devise (exposant ISO 4217) :
  - XAF, XOF, RWF, UGX… : exposant 0  -> 5 000 XAF est stocké 5000
  - KES, GHS, NGN, CDF… : exposant 2  -> 150,00 KES est stocké 15000

Règle d'arrondi de la commission (documentée, en faveur de PayLinko) :
  commission = gross × taux, arrondie AU SUPÉRIEUR à l'unité ENTIÈRE de la devise.
  Ex. 1 999 XAF × 10 % = 199,9 -> 200 XAF ; net vendeur = 1 799 XAF.
  Ex. 155,50 KES × 10 % = 15,55 -> 16,00 KES ; net vendeur = 139,50 KES.
Arrondir à l'unité entière garantit que les montants envoyés aux opérateurs
qui n'acceptent pas les décimales restent valides quand le prix est entier.
"""

from dataclasses import dataclass
from decimal import ROUND_CEILING, Decimal, InvalidOperation

# Exposants ISO 4217 (métadonnée monétaire, pas une liste de pays/opérateurs supportés).
_EXPONENTS = {
    "XAF": 0, "XOF": 0, "RWF": 0, "UGX": 0, "GNF": 0, "BIF": 0, "KMF": 0, "DJF": 0,
    "KES": 2, "GHS": 2, "NGN": 2, "CDF": 2, "TZS": 2, "ZMW": 2, "MWK": 2, "MZN": 2,
    "SLE": 2, "ETB": 2, "LSL": 2, "ZAR": 2, "EUR": 2, "USD": 2, "MAD": 2,
}


def exponent(currency: str) -> int:
    return _EXPONENTS.get(currency.upper(), 2)


def unit(currency: str) -> int:
    """Nombre d'unités mineures dans une unité majeure (1 pour XAF, 100 pour KES)."""
    return 10 ** exponent(currency)


def to_minor(amount: str | int | Decimal, currency: str) -> int:
    """'150.5' KES -> 15050. Refuse plus de décimales que la devise n'en a."""
    try:
        d = Decimal(str(amount))
    except InvalidOperation as e:
        raise ValueError("Montant invalide") from e
    scaled = d * unit(currency)
    if scaled != scaled.to_integral_value():
        raise ValueError(f"Trop de décimales pour {currency}")
    return int(scaled)


def to_major_str(amount_minor: int, currency: str) -> str:
    """15050 KES -> '150.50' ; 5000 XAF -> '5000' (format attendu par les agrégateurs)."""
    exp = exponent(currency)
    if exp == 0:
        return str(amount_minor)
    q = Decimal(amount_minor) / unit(currency)
    return f"{q:.{exp}f}"


@dataclass(frozen=True)
class Split:
    gross: int
    commission: int
    net: int
    rate: Decimal


def split_amount(gross: int, currency: str, rate: Decimal) -> Split:
    if not isinstance(gross, int) or gross <= 0:
        raise ValueError("Le montant brut doit être un entier positif")
    if not (Decimal(0) <= rate < Decimal(1)):
        raise ValueError("Taux invalide")
    step = unit(currency)
    raw = Decimal(gross) * rate / step  # en unités majeures
    commission = int(raw.to_integral_value(rounding=ROUND_CEILING)) * step
    commission = min(commission, gross)
    return Split(gross=gross, commission=commission, net=gross - commission, rate=rate)


def parse_tiers(spec: str) -> list[tuple[int, Decimal]]:
    """'0:0.10,1000000:0.07' -> [(0, 0.10), (1000000, 0.07)] trié par seuil (unités majeures)."""
    tiers = []
    for part in spec.split(","):
        if not part.strip():
            continue
        threshold, rate = part.split(":")
        tiers.append((int(threshold), Decimal(rate)))
    return sorted(tiers)


def tiered_rate(cumulative_major: int, tiers: list[tuple[int, Decimal]], default: Decimal) -> Decimal:
    rate = default
    for threshold, r in tiers:
        if cumulative_major >= threshold:
            rate = r
    return rate
