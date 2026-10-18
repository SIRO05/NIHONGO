from functools import lru_cache
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    """Runtime settings, read from environment variables or backend/.env."""

    model_config = SettingsConfigDict(env_file=BACKEND_DIR / '.env', env_prefix='NIHONGO_', extra='ignore')

    secret_key: str = 'change-me-in-production'
    database_url: str = 'sqlite:///./nihongo.db'
    token_ttl_hours: int = 24 * 14
    cors_origins: list[str] = ['http://localhost:5173', 'http://127.0.0.1:5173']
    # Optional: create this admin account on startup if it does not exist yet.
    admin_email: str | None = None
    admin_password: str | None = None
    # A heartbeat may credit at most this many seconds.
    max_heartbeat_seconds: int = 60

    @field_validator('database_url')
    @classmethod
    def _sqlite_relative_to_backend(cls, v: str) -> str:
        """A relative SQLite path ("sqlite:///./nihongo.db") always means backend/nihongo.db,
        no matter from which folder the server was started."""
        prefix = 'sqlite:///'
        if v.startswith(prefix) and not v.startswith(prefix + '/') and ':memory:' not in v:
            return prefix + str((BACKEND_DIR / v[len(prefix):]).resolve())
        return v


@lru_cache
def get_settings() -> Settings:
    return Settings()
