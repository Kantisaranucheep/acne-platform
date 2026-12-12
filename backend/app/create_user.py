"""Create a dermatologist or admin account (self-registration only makes patients).

Usage:
  docker compose exec api python -m app.create_user <email> <password> <dermatologist|admin>
"""
import sys

from sqlalchemy.exc import IntegrityError

from app.db import SessionLocal
from app.models import User, UserRole
from app.security import hash_password


def main() -> None:
    if len(sys.argv) != 4 or sys.argv[3] not in ("dermatologist", "admin"):
        sys.exit(__doc__)
    email, password, role = sys.argv[1].lower(), sys.argv[2], UserRole(sys.argv[3])
    if len(password) < 8:
        sys.exit("password must be at least 8 characters")

    with SessionLocal() as db:
        db.add(User(email=email, password_hash=hash_password(password), role=role))
        try:
            db.commit()
        except IntegrityError:
            sys.exit(f"{email} already exists")
    print(f"created {role.value}: {email}")


if __name__ == "__main__":
    main()
