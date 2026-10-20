import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select

from .config import get_settings
from .db import Base, SessionLocal, engine
from .legacy_ids import migrate_progress
from .models import User
from .routers import admin, auth, groups, imports, library, state, study
from .security import hash_password


def init_db():
    Base.metadata.create_all(engine)
    s = get_settings()
    if s.secret_key in ('change-me', 'change-me-in-production') or len(s.secret_key) < 32:
        logging.getLogger('uvicorn.error').warning('NIHONGO_SECRET_KEY is weak or default — set a long random value in backend/.env')
    if s.admin_email and s.admin_password:
        with SessionLocal() as db:
            if not db.scalar(select(User).where(User.email == s.admin_email.lower())):
                db.add(User(email=s.admin_email.lower(), name='Admin', role='admin', password_hash=hash_password(s.admin_password)))
                db.commit()
    with SessionLocal() as db:
        imports.cleanup_orphans(db)
        migrate_progress(db)  # old position-based word ids → stable ids


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


def create_app() -> FastAPI:
    app = FastAPI(title='Nihongo API', version='0.1.0', lifespan=lifespan)
    app.add_middleware(CORSMiddleware, allow_origins=get_settings().cors_origins, allow_credentials=True,
                       allow_methods=['*'], allow_headers=['*'])
    for r in (auth.router, study.router, state.router, groups.router, admin.router, library.router, imports.router):
        app.include_router(r, prefix='/api')

    @app.get('/api/health')
    def health():
        return {'ok': True}

    return app


app = create_app()
