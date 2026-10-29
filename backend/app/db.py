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


def add_missing_columns(eng) -> list[str]:
    """New columns of existing tables (create_all only makes new tables): ALTER TABLE … ADD COLUMN with the model's
    default, so an older database (the site's, a copy's) keeps its data and gets the new fields."""
    from sqlalchemy import inspect, text
    added = []
    insp = inspect(eng)
    with eng.begin() as conn:
        for table in Base.metadata.sorted_tables:
            if not insp.has_table(table.name):
                continue
            have = {c['name'] for c in insp.get_columns(table.name)}
            for col in table.columns:
                if col.name in have:
                    continue
                default = col.default.arg if col.default is not None and not callable(col.default.arg) else None
                ddl = f'ALTER TABLE {table.name} ADD COLUMN {col.name} {col.type.compile(eng.dialect)}'
                if default is not None:
                    ddl += f" DEFAULT {default if isinstance(default, (int, float)) else repr(str(default))}"
                conn.execute(text(ddl))
                added.append(f'{table.name}.{col.name}')
    return added
