"""Vérification rapide du connecteur contre le SANDBOX pawaPay (aucun argent réel).

Prérequis : PAWAPAY_API_TOKEN (jeton sandbox) dans .env ou dans l'environnement.
Usage (PowerShell) :
    .\\.venv\\Scripts\\python.exe scripts\\pawapay_smoke.py
    .\\.venv\\Scripts\\python.exe scripts\\pawapay_smoke.py --payout

Utilise les numéros de test officiels du Cameroun (MTN_MOMO_CMR) :
    237653456789 -> COMPLETED ; 237653456039 -> FAILED (PAYMENT_NOT_APPROVED)
"""

import sys
import time
import uuid
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import get_settings  # noqa: E402
from app.payments.base import DepositRequest, PayoutRequest  # noqa: E402
from app.payments.pawapay import PawaPayProvider  # noqa: E402


def wait(fn, ref: str, label: str, timeout: int = 90):
    start = time.time()
    while True:
        r = fn(ref)
        if r.status != "pending" or time.time() - start > timeout:
            print(f"  {label} {ref} -> {r.status} {r.failure_reason or ''}")
            return r
        time.sleep(3)


def main() -> int:
    s = get_settings()
    if "sandbox" not in s.pawapay_base_url:
        print("Refusé : ce script ne s'exécute que sur le sandbox pawaPay.")
        return 2
    p = PawaPayProvider()
    print("1. Configuration active")
    countries = p.list_countries_and_operators()
    print(f"  {len(countries)} pays : " + ", ".join(f"{c.code}({c.currency})" for c in countries))
    cmr = next((c for c in countries if c.code == "CMR"), None)
    if not cmr or not any(o.code == "MTN_MOMO_CMR" and o.deposits for o in cmr.operators):
        print("  MTN_MOMO_CMR non configuré sur ce compte sandbox : test d'encaissement ignoré.")
        return 1

    print("2. Encaissement réussi (237653456789)")
    ok = p.create_deposit(DepositRequest(str(uuid.uuid4()), 1000, "XAF", "CMR", "MTN_MOMO_CMR", "237653456789", "Test PayLinko"))
    print(f"  initiation : {ok.status}")
    r1 = wait(p.get_deposit_status, ok.provider_ref, "statut")

    print("3. Encaissement refusé (237653456039)")
    ko = p.create_deposit(DepositRequest(str(uuid.uuid4()), 1000, "XAF", "CMR", "MTN_MOMO_CMR", "237653456039", "Test PayLinko"))
    r2 = wait(p.get_deposit_status, ko.provider_ref, "statut")

    print("4. Identifiant inconnu")
    r3 = p.get_deposit_status(str(uuid.uuid4()))
    print(f"  -> {r3.status} ({r3.failure_reason})")

    good = r1.status == "success" and r2.status == "failed" and r3.status == "failed"
    if "--payout" in sys.argv:
        print("5. Versement (237653456789)")
        po = p.create_payout(PayoutRequest(str(uuid.uuid4()), 900, "XAF", "CMR", "MTN_MOMO_CMR", "237653456789", "Vente PayLinko"))
        r4 = wait(p.get_payout_status, po.provider_ref, "statut")
        good = good and r4.status == "success"
    print("RÉSULTAT :", "OK" if good else "ÉCHEC")
    return 0 if good else 1


if __name__ == "__main__":
    raise SystemExit(main())
