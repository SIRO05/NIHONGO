import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select

from .config import BACKEND_DIR, get_settings
from .db import Base, SessionLocal, add_missing_columns, engine
from .legacy_ids import migrate_progress
from .models import User
from .routers import admin, audio, auth, cards, groups, imports, library, state, study, words
from .security import hash_password


def init_db():
    Base.metadata.create_all(engine)
    add_missing_columns(engine)  # new fields of older databases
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
    for r in (auth.router, study.router, state.router, groups.router, admin.router, library.router, imports.router, audio.router, cards.router, words.router):
        app.include_router(r, prefix='/api')

    @app.get('/api/health')
    def health():
        return {'ok': True}

    if get_settings().serve_site:
        site, public = BACKEND_DIR.parent / 'frontend' / 'dist', BACKEND_DIR.parent / 'frontend' / 'public'

        # lists and the page itself are checked for a newer version every time (the book list changes when books are
        # added); pictures, audio and the hashed scripts may be kept by the browser
        fresh = {'Cache-Control': 'no-cache'}

        @app.get('/{path:path}', include_in_schema=False)
        def site_file(path: str):
            """The built site; content (book pages, audio, word lists) straight from frontend/public — as Caddy does."""
            if path.startswith('api/'):
                raise HTTPException(404, 'Not found')
            for root in (site, public):
                f = (root / path).resolve()
                if path and f.is_file() and root.resolve() in f.parents:
                    return FileResponse(f, headers=fresh if f.suffix in ('.json', '.html') else None)
            return FileResponse(site / 'index.html', headers=fresh)  # the app's own pages (#/…) all start from index.html

    return app


app = create_app()
