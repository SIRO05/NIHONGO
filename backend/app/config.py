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

    # Imported textbooks (each user imports their own copy of a book; see routers/imports.py).
    # They are stored on this machine only and, by default, served only to the local network (Wi-Fi / LAN).
    data_dir: Path = BACKEND_DIR / 'data'
    imports_local_only: bool = True
    imports_quota_mb: int = 4000  # per user
    # A folder where an admin/teacher can simply drop PDF/audio files (shown in the import wizard).
    inbox_dir: Path = BACKEND_DIR.parent.parent / 'books' / 'inbox'
    # Optional Claude analysis of imported books (otherwise only the built-in offline analyzer is used).
    # ANTHROPIC_API_KEY in the environment works too.
    anthropic_api_key: str | None = None
    # Serve the built site (frontend/dist, `npm run build`) and its content from this server too — no Node.js needed
    # (start.sh does this when Node.js is missing, e.g. a copy of the site on another laptop).
    serve_site: bool = False
    ai_model: str = 'claude-opus-5-5'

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
