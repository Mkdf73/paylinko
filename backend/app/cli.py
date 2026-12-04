"""Commandes d'administration.

  python -m app.cli create-admin admin@paylinko.local MotDePasseFort "Admin PayLinko"
"""

import sys

from sqlalchemy import select

from app.db import SessionLocal
from app.models import KycStatus, Role, User
from app.security import hash_password


def create_admin(email: str, password: str, name: str = "Administrateur") -> None:
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.email == email.lower()))
        if user:
            user.role = Role.ADMIN
            user.password_hash = hash_password(password)
            print(f"Utilisateur existant promu admin : {email}")
        else:
            db.add(User(full_name=name, email=email.lower(), password_hash=hash_password(password), country="CMR", currency="XAF", role=Role.ADMIN, kyc_status=KycStatus.APPROVED))
            print(f"Admin créé : {email}")
        db.commit()


def main(argv: list[str]) -> int:
    if len(argv) >= 3 and argv[0] == "create-admin":
        create_admin(argv[1], argv[2], argv[3] if len(argv) > 3 else "Administrateur")
        return 0
    print(__doc__)
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
