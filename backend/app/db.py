from collections.abc import Iterator

from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import get_settings


class Base(DeclarativeBase):
    pass


def make_engine(url: str):
    if not url.startswith('sqlite'):
        return create_engine(url)
    eng = create_engine(url, connect_args={'check_same_thread': False})

    @event.listens_for(eng, 'connect')
    def _fk(dbapi_conn, _):
        dbapi_conn.execute('PRAGMA foreign_keys=ON')
    return eng


engine = make_engine(get_settings().database_url)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
