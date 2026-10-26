from datetime import date, datetime, timezone
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

Lang = Literal['ja', 'en', 'ru', 'uz']
TransLang = Literal['en', 'ru', 'uz']
Role = Literal['student', 'teacher', 'admin']
Status = Literal['new', 'learning', 'known']


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    email: EmailStr
    name: str
    role: Role
    is_active: bool
    ui_lang: str
    trans_lang: str
    created_at: datetime


class RegisterIn(BaseModel):
    email: EmailStr
    name: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=6, max_length=128)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class TokenOut(BaseModel):
    token: str
    user: UserOut


class PrefsIn(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    ui_lang: Lang | None = None
    trans_lang: TransLang | None = None


class PasswordIn(BaseModel):
    old_password: str
    new_password: str = Field(min_length=6, max_length=128)


class ProgressItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    word_id: str = Field(max_length=20)
    status: Status
    correct: int = Field(default=0, ge=0)
    wrong: int = Field(default=0, ge=0)
    updated_at: datetime

    @field_validator('updated_at')
    @classmethod
    def _utc(cls, v: datetime) -> datetime:
        # SQLite drops the timezone; all stored times are UTC
        return v.replace(tzinfo=timezone.utc) if v.tzinfo is None else v.astimezone(timezone.utc)


class GuestTimeRow(BaseModel):
    day: date
    activity: str = Field(max_length=20)
    scope: str = Field(default='', max_length=30)
    seconds: int = Field(ge=1, le=10_000_000)  # more than a day is cut to the day (routers/study.py)


class GuestTimeIn(BaseModel):
    """Study time a guest collected in the browser, moved to the account when they sign up / log in."""
    rows: list[GuestTimeRow] = Field(max_length=2000)


class HeartbeatIn(BaseModel):
    activity: str = Field(max_length=20)
    scope: str = Field(default='', max_length=30)
    seconds: int = Field(ge=1, le=300)


class QuizResultIn(BaseModel):
    scope: str = Field(max_length=30)
    mode: str = Field(max_length=20)
    total: int = Field(ge=1, le=1000)
    correct: int = Field(ge=0, le=1000)
    duration_sec: int = Field(default=0, ge=0, le=86400)


class QuizResultOut(QuizResultIn):
    model_config = ConfigDict(from_attributes=True)
    id: int
    created_at: datetime


class GroupIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)


class JoinIn(BaseModel):
    code: str = Field(min_length=4, max_length=12)


class AdminUserPatch(BaseModel):
    role: Role | None = None
    is_active: bool | None = None


class StateItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    key: str = Field(min_length=1, max_length=120)
    value: str = Field(max_length=20000)  # JSON-encoded
    updated_at: datetime

    @field_validator('updated_at')
    @classmethod
    def _utc(cls, v: datetime) -> datetime:
        return v.replace(tzinfo=timezone.utc) if v.tzinfo is None else v.astimezone(timezone.utc)
