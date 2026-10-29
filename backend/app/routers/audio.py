"""Sounds of the user's own and corrections of the site's sounds.

  • «Мои записи» — recordings uploaded or recorded in the browser, kept in the account (UserAudio): played, shared,
    deleted (the file is removed for good, with every correction that used it).
  • «⚑ Неверный звук» — a word's / example's sound that is wrong is
      – sent for review (AudioFlag): the admin, the teachers and the owner of the imported book see it in
        «Исправление ресурсов», fix it for everyone (AudioFix scope 'global') and close it;
      – or fixed by the user for themselves (AudioFix scope 'user'): it holds only in their account.
    A fix is the clip's bounds moved on the book's track, a recording of one's own, or the sound synthesised again.
    Fixes of a book are kept by its title: a new import of the same book gets them again.
"""
import json
import subprocess
import tempfile
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import delete, or_, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..models import AudioFix, AudioFlag, ImportedBook, User, UserAudio
from ..security import current_user
from .imports import books_dir, file_user, _get as get_book

router = APIRouter(prefix='/audio', tags=['audio'])
ROOT = Path(__file__).resolve().parent.parent.parent.parent
PY = ROOT / '.work' / 'venv' / 'bin' / 'python'
MAX_BYTES = 15 * 2**20  # one recording
QUOTA = 300 * 2**20  # all recordings of a user
EXTS = {'audio/webm': '.webm', 'audio/ogg': '.ogg', 'audio/mpeg': '.mp3', 'audio/mp3': '.mp3', 'audio/mp4': '.m4a',
        'audio/x-m4a': '.m4a', 'audio/aac': '.aac', 'audio/wav': '.wav', 'audio/x-wav': '.wav', 'audio/wave': '.wav',
        'audio/flac': '.flac', 'video/webm': '.webm'}


def audio_dir(user_id: int) -> Path:
    d = get_settings().data_dir / 'user_audio' / str(user_id)
    d.mkdir(parents=True, exist_ok=True)
    return d


def audio_file(a: UserAudio) -> Path:
    return audio_dir(a.user_id) / f'{a.id}{a.ext}'


def optional_user(request: Request, db: Session = Depends(get_db)) -> User | None:
    try:
        return file_user(request, db)
    except HTTPException:
        return None


def is_staff(user: User | None) -> bool:
    return bool(user) and user.role in ('admin', 'teacher')


def _out(a: UserAudio) -> dict:
    return {'id': a.id, 'label': a.label, 'mime': a.mime, 'size': a.size_bytes, 'created_at': a.created_at,
            'url': f'/api/audio/mine/{a.id}/file'}


def save_upload(db: Session, user: User, data: bytes, mime: str, label: str) -> UserAudio:
    if not data:
        raise HTTPException(400, 'Empty file')
    if len(data) > MAX_BYTES:
        raise HTTPException(413, 'The recording is too big (15 MB at most)')
    used = sum(x.size_bytes for x in db.scalars(select(UserAudio).where(UserAudio.user_id == user.id)))
    if used + len(data) > QUOTA:
        raise HTTPException(413, 'No room left for recordings (300 MB): delete some in «Мои записи»')
    mime = (mime or '').split(';')[0].strip().lower()
    ext = EXTS.get(mime)
    if not ext:
        raise HTTPException(415, 'Not an audio file')
    a = UserAudio(user_id=user.id, label=label[:200], ext=ext, mime=mime, size_bytes=len(data))
    db.add(a)
    db.flush()
    audio_file(a).write_bytes(data)
    db.commit()
    return a


# ---------------------------------------------------------------- «Мои записи»
@router.get('/mine')
def my_audio(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(UserAudio).where(UserAudio.user_id == user.id).order_by(UserAudio.id.desc()))
    return [_out(a) for a in rows]


@router.post('/mine')
async def upload_audio(request: Request, label: str = '', user: User = Depends(current_user), db: Session = Depends(get_db)):
    """The file is the body of the request (its type in Content-Type); the name in ?label=."""
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > MAX_BYTES:
            raise HTTPException(413, 'The recording is too big (15 MB at most)')
    return _out(save_upload(db, user, bytes(data), request.headers.get('content-type', ''), label))


class LabelIn(BaseModel):
    label: str = Field(max_length=200)


@router.patch('/mine/{audio_id}')
def rename_audio(audio_id: int, data: LabelIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    a = db.get(UserAudio, audio_id)
    if a is None or a.user_id != user.id:
        raise HTTPException(404, 'Recording not found')
    a.label = data.label
    db.commit()
    return _out(a)


@router.delete('/mine/{audio_id}')
def delete_audio(audio_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Removed for good: the file, and the corrections that played it."""
    a = db.get(UserAudio, audio_id)
    if a is None or a.user_id != user.id:
        raise HTTPException(404, 'Recording not found')
    fixes = db.execute(delete(AudioFix).where(AudioFix.audio_id == a.id)).rowcount
    audio_file(a).unlink(missing_ok=True)
    db.delete(a)
    db.commit()
    return {'ok': True, 'fixes_removed': fixes}


@router.get('/mine/{audio_id}/file')
def audio_data(audio_id: int, request: Request, db: Session = Depends(get_db)):
    """The recording: its owner, and anyone when a correction for everyone or a shared card plays it."""
    a = db.get(UserAudio, audio_id)
    if a is None:
        raise HTTPException(404, 'Recording not found')
    public = db.scalar(select(AudioFix.id).where(AudioFix.audio_id == a.id, AudioFix.scope == 'global').limit(1))
    if not public:
        user = optional_user(request, db)
        if user is None or (user.id != a.user_id and user.role != 'admin'):
            raise HTTPException(404, 'Recording not found')
    f = audio_file(a)
    if not f.is_file():
        raise HTTPException(404, 'Recording not found')
    return FileResponse(f, media_type=a.mime, headers={'Cache-Control': 'private, max-age=86400'})


# ---------------------------------------------------------------- synthesis and automatic search (.work/venv)
class SynthIn(BaseModel):
    text: str = Field(max_length=300)
    kana: str = Field('', max_length=300)
    label: str = Field('', max_length=200)


@router.post('/synth')
def synthesise(data: SynthIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """The text synthesised again (VOICEVOX when installed, else Open JTalk; read as its kana), kept as a recording."""
    if not PY.is_file():
        raise HTTPException(501, 'Synthesis is not installed on this server (.work/venv with pyopenjtalk)')
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / 'say.mp3'
        r = subprocess.run([str(PY), '-I', 'tools/say.py', data.text, data.kana, str(out)], cwd=ROOT,
                           capture_output=True, text=True, timeout=180)  # the first call starts VOICEVOX
        if r.returncode or not out.is_file():
            raise HTTPException(500, 'Synthesis failed')
        a = save_upload(db, user, out.read_bytes(), 'audio/mpeg', data.label or f'🤖 {data.text}')
    return {**_out(a), 'said': r.stdout.strip()}


class FindIn(BaseModel):
    book_id: str
    src: str = Field(max_length=200)
    start: float
    end: float
    text: str = Field(max_length=300)
    written: str = Field('', max_length=300)


@router.post('/find')
def find_clip(data: FindIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Where the card's text is said on the book's track near the clip (speech recognition)."""
    b = get_book(db, data.book_id, user)
    track = books_dir() / b.id / data.src
    if not data.src.startswith('a/') or '..' in data.src or not track.is_file():
        raise HTTPException(404, 'Track not found')
    if not PY.is_file():
        raise HTTPException(501, 'Speech recognition is not installed on this server (.work/venv with faster-whisper)')
    args = [str(PY), '-I', 'tools/find_clip.py', str(track), f'{data.start:.2f}', f'{data.end:.2f}', data.text]
    r = subprocess.run(args + ([data.written] if data.written else []), cwd=ROOT, capture_output=True, text=True, timeout=600)
    if r.returncode:
        raise HTTPException(500, 'The search failed')
    return json.loads(r.stdout.strip().splitlines()[-1])


# ---------------------------------------------------------------- corrections
def clip_src_ok(src: str) -> bool:
    """A track of a book (a/…), or several joined in order (a/03-01.mp3+a/03-02.mp3: a 聴解 question with its
    neighbours, cut again where the user says)."""
    parts = src.split('+')
    return 0 < len(parts) <= 4 and all(p.startswith('a/') and '..' not in p and '/' not in p[2:] for p in parts)


def _fix_out(f: AudioFix) -> dict:
    return {'id': f.id, 'target': f.target, 'scope': f.scope, 'kind': f.kind, 'src': f.src, 'start': f.start,
            'end': f.end, 'label': f.label, 'audio': f'/api/audio/mine/{f.audio_id}/file' if f.audio_id else None,
            'mine': True, 'created_at': f.created_at}


@router.get('/fixes')
def list_fixes(user: User | None = Depends(optional_user), db: Session = Depends(get_db)):
    """The corrections in force for this user: those for everyone, and their own (which win)."""
    q = select(AudioFix).where(or_(AudioFix.scope == 'global', AudioFix.user_id == (user.id if user else -1)))
    out = []
    for f in db.scalars(q):
        if f.scope == 'user' and (not user or f.user_id != user.id):
            continue
        d = _fix_out(f)
        d['mine'] = bool(user) and f.user_id == user.id
        out.append(d)
    return out


def _can_fix_for_all(db: Session, user: User, target: str, book_id: str) -> bool:
    """The admin and the teachers fix any sound for everyone; the owner of an imported book its words."""
    if is_staff(user):
        return True
    if not target.startswith(('book:', 'track:')) or not book_id:
        return False
    b = db.get(ImportedBook, book_id)
    titles = {t for t in (b.title, json.loads(b.meta or '{}').get('title', '')) if t} if b else set()
    return bool(b) and b.owner_id == user.id and any(target.startswith(f'{k}:{t}:') for t in titles for k in ('book', 'track'))


class FixIn(BaseModel):
    target: str = Field(max_length=300)
    scope: str = Field('user', pattern='^(user|global)$')
    kind: str = Field(pattern='^(clip|file)$')
    src: str = Field('', max_length=200)
    start: float = 0
    end: float = 0
    audio_id: int | None = None
    label: str = Field('', max_length=200)
    book_id: str = ''
    flag_id: int | None = None  # the review it closes


@router.put('/fixes')
def save_fix(data: FixIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if data.scope == 'global' and not _can_fix_for_all(db, user, data.target, data.book_id):
        raise HTTPException(403, 'Only the admin, a teacher or the book’s owner fixes a sound for everyone')
    if data.kind == 'clip' and (data.end - data.start <= 0.05 or data.end - data.start > 1800 or not clip_src_ok(data.src)):
        raise HTTPException(400, 'Wrong bounds of the clip')
    if data.kind == 'file':
        a = db.get(UserAudio, data.audio_id or 0)
        if a is None or a.user_id != user.id:
            raise HTTPException(400, 'Recording not found')
    owner = None if data.scope == 'global' else user.id
    f = db.scalar(select(AudioFix).where(AudioFix.target == data.target, AudioFix.scope == data.scope,
                                         *([AudioFix.user_id == owner] if owner else [])))
    if f is None:
        f = AudioFix(target=data.target, scope=data.scope, user_id=user.id)
        db.add(f)
    f.user_id, f.kind, f.src, f.start, f.end = user.id, data.kind, data.src, data.start, data.end
    f.audio_id, f.label = (data.audio_id if data.kind == 'file' else None), data.label
    if data.flag_id and data.scope == 'global':
        flag = db.get(AudioFlag, data.flag_id)
        if flag:
            flag.status, flag.resolved_by = 'fixed', user.id
    db.commit()
    return _fix_out(f)


@router.delete('/fixes/{fix_id}')
def revert_fix(fix_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """«Вернуть исходный»: the correction removed (one's own; for everyone — by whoever may fix it)."""
    f = db.get(AudioFix, fix_id)
    if f is None:
        raise HTTPException(404, 'Correction not found')
    if f.scope == 'user' and f.user_id != user.id:
        raise HTTPException(404, 'Correction not found')
    if f.scope == 'global' and f.user_id != user.id and not is_staff(user):
        raise HTTPException(403, 'Only the admin, a teacher or who made it removes a correction for everyone')
    db.delete(f)
    db.commit()
    return {'ok': True}


# ---------------------------------------------------------------- «⚑ Неверный звук» for review
class FlagIn(BaseModel):
    target: str = Field(max_length=300)
    book_id: str = Field('', max_length=40)
    label: str = Field('', max_length=200)
    reading: str = Field('', max_length=200)
    sound: str = Field('', max_length=400)
    src: str = Field('', max_length=200)
    start: float = 0
    end: float = 0
    note: str = Field('', max_length=500)
    field: str = Field('', pattern=r'^(|word|reading|tr\.(ru|uz|en)|ex\.(ja|kana|ru|uz|en)|track)$')
    proposed: str = Field('', max_length=2000)


def _flag_out(f: AudioFlag) -> dict:
    return {'id': f.id, 'target': f.target, 'book_id': f.book_id, 'label': f.label, 'reading': f.reading,
            'sound': f.sound, 'src': f.src, 'start': f.start, 'end': f.end, 'note': f.note, 'status': f.status,
            'field': f.field or '', 'proposed': f.proposed or '',
            'created_at': f.created_at, 'user': {'id': f.user.id, 'name': f.user.name}}


@router.post('/flags')
def send_flag(data: FlagIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    same = db.scalar(select(AudioFlag).where(AudioFlag.target == data.target, AudioFlag.field == data.field,
                                             AudioFlag.user_id == user.id, AudioFlag.status == 'open'))
    f = same or AudioFlag(user_id=user.id)
    for k, v in data.model_dump().items():
        setattr(f, k, v)
    if not same:
        db.add(f)
    db.commit()
    db.refresh(f)
    return _flag_out(f)


@router.get('/flags')
def list_flags(status: str = 'open', user: User = Depends(current_user), db: Session = Depends(get_db)):
    """What this user may fix for everyone: all (admin, teachers) or the words of their own imported books."""
    q = select(AudioFlag).order_by(AudioFlag.id.desc())
    if status != 'all':
        q = q.where(AudioFlag.status == status)
    if not is_staff(user):
        mine = select(ImportedBook.id).where(ImportedBook.owner_id == user.id)
        q = q.where(AudioFlag.book_id.in_(mine))
    return [_flag_out(f) for f in db.scalars(q.limit(500))]


@router.get('/flags/sent')
def my_flags(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return [_flag_out(f) for f in db.scalars(select(AudioFlag).where(AudioFlag.user_id == user.id).order_by(AudioFlag.id.desc()).limit(200))]


class ResolveIn(BaseModel):
    status: str = Field(pattern='^(open|fixed|rejected)$')


@router.post('/flags/{flag_id}')
def resolve_flag(flag_id: int, data: ResolveIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    f = db.get(AudioFlag, flag_id)
    if f is None or not _can_fix_for_all(db, user, f.target, f.book_id):
        raise HTTPException(404, 'Not found')
    f.status, f.resolved_by = data.status, user.id
    db.commit()
    return _flag_out(f)
