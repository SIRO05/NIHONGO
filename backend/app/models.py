from datetime import date, datetime, timezone

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base

ROLES = ('student', 'teacher', 'admin')
CARD_STATUSES = ('new', 'learning', 'known')
# Study activities tracked by the time controller. New modules add their key here.
ACTIVITIES = ('kanji_cards', 'kanji_list', 'kanji_writing', 'quiz', 'listening', 'reading', 'grammar', 'other')


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = 'users'

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(100))
    password_hash: Mapped[str] = mapped_column(String(100))
    role: Mapped[str] = mapped_column(String(20), default='student')
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    ui_lang: Mapped[str] = mapped_column(String(5), default='ru')
    trans_lang: Mapped[str] = mapped_column(String(5), default='ru')
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_heartbeat_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    groups_owned: Mapped[list['Group']] = relationship(back_populates='teacher', cascade='all, delete-orphan')


class Group(Base):
    """A class created by a teacher; students join it with the invite code."""

    __tablename__ = 'groups'

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    teacher_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'))
    invite_code: Mapped[str] = mapped_column(String(12), unique=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    teacher: Mapped[User] = relationship(back_populates='groups_owned')
    members: Mapped[list['GroupMember']] = relationship(back_populates='group', cascade='all, delete-orphan')


class GroupMember(Base):
    __tablename__ = 'group_members'

    group_id: Mapped[int] = mapped_column(ForeignKey('groups.id', ondelete='CASCADE'), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    joined_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    group: Mapped[Group] = relationship(back_populates='members')
    user: Mapped[User] = relationship()


class CardProgress(Base):
    __tablename__ = 'card_progress'

    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    word_id: Mapped[str] = mapped_column(String(20), primary_key=True)  # e.g. "N3-0027"
    status: Mapped[str] = mapped_column(String(10), default='new')
    correct: Mapped[int] = mapped_column(Integer, default=0)
    wrong: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class TimeLog(Base):
    """Seconds spent per user, day, activity and scope (e.g. a section key "N3-1-2")."""

    __tablename__ = 'time_logs'
    __table_args__ = (UniqueConstraint('user_id', 'day', 'activity', 'scope'),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    day: Mapped[date] = mapped_column(Date)
    activity: Mapped[str] = mapped_column(String(20))
    scope: Mapped[str] = mapped_column(String(30), default='')
    seconds: Mapped[int] = mapped_column(Integer, default=0)


class QuizResult(Base):
    __tablename__ = 'quiz_results'

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    scope: Mapped[str] = mapped_column(String(30))
    mode: Mapped[str] = mapped_column(String(20))
    total: Mapped[int] = mapped_column(Integer)
    correct: Mapped[int] = mapped_column(Integer)
    duration_sec: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class StudyState(Base):
    """Generic synced key/value study state for the textbook modules (grammar, reading, listening).

    Keys are namespaced by the client, e.g. "unit:irodori-starter:L01" (unit progress, answers, notes)
    or "srs:<card id>" (a spaced-repetition card with its schedule). The newest version of a key wins.
    """

    __tablename__ = 'study_state'

    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    key: Mapped[str] = mapped_column(String(120), primary_key=True)
    value: Mapped[str] = mapped_column(Text)  # JSON
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class SiteSetting(Base):
    """Site-wide settings managed by admins (JSON values), e.g. "hidden_books": ["jlpt-n1", ...]."""

    __tablename__ = 'site_settings'

    key: Mapped[str] = mapped_column(String(60), primary_key=True)
    value: Mapped[str] = mapped_column(Text, default='null')
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class ImportedBook(Base):
    """A textbook imported by a user from their own copy (PDF + audio). Files live in <data_dir>/books/<id>/,
    the structure in book.json there; `meta` keeps a library summary. Visible to the owner, and to the
    owner's classes when share == 'class'."""

    __tablename__ = 'imported_books'

    id: Mapped[str] = mapped_column(String(40), primary_key=True)  # "my-3f9a1c2b"
    owner_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    title: Mapped[str] = mapped_column(String(200), default='')
    share: Mapped[str] = mapped_column(String(10), default='private')  # private | class
    status: Mapped[str] = mapped_column(String(10), default='draft')  # draft | ready
    meta: Mapped[str] = mapped_column(Text, default='{}')  # JSON summary for the library list
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    owner: Mapped[User] = relationship()


class UserAudio(Base):
    """A recording of the user's own (uploaded or recorded in the browser): a correction of a word's sound, the voice
    of an own kanji card, or just kept in «Мои записи». The file is <data_dir>/user_audio/<user id>/<id><ext>."""

    __tablename__ = 'user_audio'

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    label: Mapped[str] = mapped_column(String(200), default='')
    ext: Mapped[str] = mapped_column(String(8), default='.webm')
    mime: Mapped[str] = mapped_column(String(60), default='audio/webm')
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AudioFix(Base):
    """A corrected sound of a word / example. target = what it is the sound of: «dict:<word id>:word»,
    «book:<book title>:<word number>:example» (by the title, so it holds for every copy of the book and after a new
    import of it). scope 'global' (made by an admin / teacher / the book's owner: for everyone) or 'user' (made by a
    user for themselves: only in their account, at their own responsibility). kind: 'clip' = [start, end] of the
    book's track `src`; 'file' = a recording (UserAudio `audio_id`, or a synthesised file)."""

    __tablename__ = 'audio_fixes'
    __table_args__ = (UniqueConstraint('target', 'scope', 'user_id'),)

    id: Mapped[int] = mapped_column(primary_key=True)
    target: Mapped[str] = mapped_column(String(300), index=True)
    scope: Mapped[str] = mapped_column(String(10), default='user')  # global | user
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)  # who made it
    kind: Mapped[str] = mapped_column(String(10), default='clip')  # clip | file
    src: Mapped[str] = mapped_column(String(200), default='')  # clip: the track's file in the book (a/001.mp3)
    start: Mapped[float] = mapped_column(default=0.0)
    end: Mapped[float] = mapped_column(default=0.0)
    audio_id: Mapped[int | None] = mapped_column(ForeignKey('user_audio.id', ondelete='SET NULL'), nullable=True)
    label: Mapped[str] = mapped_column(String(200), default='')  # the word, for the lists
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class AudioFlag(Base):
    """«⚑ Неверный звук» sent for review: the admin, the teachers and the book's owner see it in «Исправление
    ресурсов», fix it for everyone (an AudioFix 'global') and close it."""

    __tablename__ = 'audio_flags'

    id: Mapped[int] = mapped_column(primary_key=True)
    target: Mapped[str] = mapped_column(String(300), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    book_id: Mapped[str] = mapped_column(String(40), default='')  # an imported book: its owner may fix it
    label: Mapped[str] = mapped_column(String(200), default='')
    reading: Mapped[str] = mapped_column(String(200), default='')
    sound: Mapped[str] = mapped_column(String(400), default='')  # what played: the clip address / file / synthesis
    src: Mapped[str] = mapped_column(String(200), default='')
    start: Mapped[float] = mapped_column(default=0.0)
    end: Mapped[float] = mapped_column(default=0.0)
    note: Mapped[str] = mapped_column(String(500), default='')
    # '' = the sound; a text field (word, reading, tr.uz, ex.ja, ex.uz …) with the value the user proposes
    field: Mapped[str] = mapped_column(String(20), default='')
    proposed: Mapped[str] = mapped_column(Text, default='')
    status: Mapped[str] = mapped_column(String(10), default='open')  # open | fixed | rejected
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    resolved_by: Mapped[int | None] = mapped_column(ForeignKey('users.id', ondelete='SET NULL'), nullable=True)

    user: Mapped[User] = relationship(foreign_keys=[user_id])


class OwnCard(Base):
    """A kanji / word card the user made («Словарь → Мои кандзи»): the word, its furigana, an example, translations,
    a level and the voice — a recording of their own (UserAudio)."""

    __tablename__ = 'own_cards'

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    word: Mapped[str] = mapped_column(String(60))
    reading: Mapped[str] = mapped_column(String(120), default='')
    example: Mapped[str] = mapped_column(String(400), default='')
    example_reading: Mapped[str] = mapped_column(String(600), default='')
    tr: Mapped[str] = mapped_column(Text, default='{}')  # {"ru": …, "uz": …, "en": …}
    example_tr: Mapped[str] = mapped_column(Text, default='{}')
    level: Mapped[str] = mapped_column(String(2), default='N5')
    audio_id: Mapped[int | None] = mapped_column(ForeignKey('user_audio.id', ondelete='SET NULL'), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class TextFix(Base):
    """A corrected text of a word card: the word, its reading, a translation, the example or its translation.
    target as AudioFix («dict:<word id>», «book:<title>:<n>»); scope 'user' (only in the account of who made it) or
    'global' (admin / teacher / the book's owner: for everyone)."""

    __tablename__ = 'text_fixes'
    __table_args__ = (UniqueConstraint('target', 'field', 'scope', 'user_id'),)

    id: Mapped[int] = mapped_column(primary_key=True)
    target: Mapped[str] = mapped_column(String(300), index=True)
    field: Mapped[str] = mapped_column(String(20))
    scope: Mapped[str] = mapped_column(String(10), default='user')
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    value: Mapped[str] = mapped_column(Text, default='')
    label: Mapped[str] = mapped_column(String(200), default='')
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class WordPicture(Base):
    """A picture of a word's meaning — a photo or a drawing the user made; only theirs.
    The file is <data_dir>/user_images/<user id>/<id><ext>."""

    __tablename__ = 'word_pictures'
    __table_args__ = (UniqueConstraint('user_id', 'target'),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    target: Mapped[str] = mapped_column(String(300))
    ext: Mapped[str] = mapped_column(String(8), default='.png')
    mime: Mapped[str] = mapped_column(String(40), default='image/png')
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
