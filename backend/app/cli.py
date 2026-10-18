"""Management commands.

    python -m app.cli create-admin --email you@example.com --password secret
    python -m app.cli set-role --email teacher@example.com --role teacher
"""
import argparse

from sqlalchemy import select

from .db import Base, SessionLocal, engine
from .models import ROLES, User
from .security import hash_password


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    a = sub.add_parser('create-admin'); a.add_argument('--email', required=True); a.add_argument('--password', required=True)
    a.add_argument('--name', default='Admin')
    r = sub.add_parser('set-role'); r.add_argument('--email', required=True); r.add_argument('--role', choices=ROLES, required=True)
    args = ap.parse_args()
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.email == args.email.lower()))
        if args.cmd == 'create-admin':
            if user is None:
                user = User(email=args.email.lower(), name=args.name, password_hash=hash_password(args.password))
                db.add(user)
            user.role = 'admin'
        else:
            if user is None:
                raise SystemExit(f'No user {args.email}')
            user.role = args.role
        db.commit()
        print(f'{user.email}: role={user.role}')


if __name__ == '__main__':
    main()
