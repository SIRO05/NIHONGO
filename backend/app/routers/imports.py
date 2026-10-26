"""Imported textbooks: every user imports their own copy of a book (PDF + audio) and the site builds lessons from it.

The heavy work (reading the PDF, rendering pages, finding the structure, cutting audio into phrases) happens in the
browser, so the server only stores files — nothing to install, works the same on a PC, a VPS or Termux on a phone.

Copyright: books are stored only on this machine (<data_dir>/books/<id>/), never in git, and by default are served
only to the local network (imports_local_only). A book is visible to its owner, and to the owner's classes when the
owner (a teacher) shares it — like a teacher bringing their own book to class.

    <id>/book.json        structure (same format as the built-in library: groups → units → pages, tracks)
    <id>/p/0001.webp      page images (rendered by the browser)
    <id>/a/<track>.<ext>  audio tracks
    <id>/text.json        text of every page (search, later re-analysis)
    <id>/ocr.json         recognised text of scanned pages (app/ocr.py), for word and kanji cards
"""
import ipaddress
import json
import mimetypes
import re
import subprocess
import secrets
import shutil
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import FileResponse
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import ai, audio_check, ocr
from ..config import get_settings
from ..db import get_db
from ..models import Group, GroupMember, ImportedBook, User
from ..security import current_user

COOKIE = 'nihongo_files'
FILE_PATH = re.compile(r'^(p/\d{4}\.webp|a/[A-Za-z0-9._-]{1,80}|text\.json)$')
READ_PATH = re.compile(r'^(p/\d{4}\.webp|a/[A-Za-z0-9._-]{1,80}|text\.json|ocr\.json)$')  # ocr.json is made by the server
AUDIO_EXT = {'.mp3', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.wav', '.flac', '.webm'}
INBOX_EXT = {'.pdf', '.zip', '.tsv'} | AUDIO_EXT  # .tsv = word list of a word book
LOCAL_NAMES = {'localhost', 'testclient'}


def local_only(request: Request):
    """Imported books never leave the local network: refuse requests from public addresses
    (also through a reverse proxy such as Caddy or the Vite dev server, which send X-Forwarded-For)."""
    if not get_settings().imports_local_only:
        return
    hosts = [request.client.host if request.client else '']
    hosts += [h.strip() for h in request.headers.get('x-forwarded-for', '').split(',') if h.strip()]
    for h in hosts:
        if h in LOCAL_NAMES:
            continue
        try:
            ip = ipaddress.ip_address(h)
        except ValueError:
            raise HTTPException(403, 'Imported books are available only in the local network')
        if not (ip.is_private or ip.is_loopback or ip.is_link_local):
            raise HTTPException(403, 'Imported books are available only in the local network')


router = APIRouter(prefix='/imports', tags=['imports'], dependencies=[Depends(local_only)])


def file_user(request: Request, db: Session = Depends(get_db)) -> User:
    """<img>/<audio> tags cannot send the Authorization header, so files also accept the session cookie."""
    auth = request.headers.get('authorization', '')
    token = auth[7:] if auth.lower().startswith('bearer ') else request.cookies.get(COOKIE)
    return current_user(HTTPAuthorizationCredentials(scheme='Bearer', credentials=token) if token else None, db)


def books_dir() -> Path:
    d = get_settings().data_dir / 'books'
    d.mkdir(parents=True, exist_ok=True)
    return d


def _can_view(db: Session, user: User, b: ImportedBook) -> bool:
    if b.owner_id == user.id or user.role == 'admin':
        return True
    if b.share != 'class':
        return False
    return db.scalar(select(func.count()).select_from(GroupMember).join(Group)
                     .where(Group.teacher_id == b.owner_id, GroupMember.user_id == user.id)) > 0


def _get(db: Session, book_id: str, user: User, write: bool = False) -> ImportedBook:
    b = db.get(ImportedBook, book_id)
    if b is None or not _can_view(db, user, b):
        raise HTTPException(404, 'Book not found')
    if write and b.owner_id != user.id and user.role != 'admin':
        raise HTTPException(403, 'Only the owner can change this book')
    return b


def _summary(b: ImportedBook, user: User) -> dict:
    return {**json.loads(b.meta or '{}'), 'id': b.id, 'title': b.title or json.loads(b.meta or '{}').get('title', ''),
            'source': 'import', 'status': b.status, 'share': b.share, 'mine': b.owner_id == user.id,
            'owner': {'id': b.owner.id, 'name': b.owner.name}, 'sizeMb': round(b.size_bytes / 2**20, 1),
            'updated_at': b.updated_at}


def _used_bytes(db: Session, user: User) -> int:
    return db.scalar(select(func.coalesce(func.sum(ImportedBook.size_bytes), 0)).where(ImportedBook.owner_id == user.id))


def _dir_size(d: Path) -> int:
    return sum(f.stat().st_size for f in d.rglob('*') if f.is_file()) if d.exists() else 0


def cleanup_orphans(db: Session):
    """Remove folders of books whose database row is gone (e.g. the owner's account was deleted)."""
    d = get_settings().data_dir / 'books'
    if not d.exists():
        return
    known = set(db.scalars(select(ImportedBook.id)).all())
    for sub in d.iterdir():
        if sub.is_dir() and sub.name.startswith('my-') and sub.name not in known:
            shutil.rmtree(sub, ignore_errors=True)


# ---------------------------------------------------------------- session cookie for files
@router.post('/session', status_code=204)
def open_session(request: Request, response: Response, user: User = Depends(current_user)):
    token = request.headers['authorization'][7:]
    response.set_cookie(COOKIE, token, httponly=True, samesite='lax', path='/api/imports',
                        max_age=get_settings().token_ttl_hours * 3600)


@router.delete('/session', status_code=204)
def close_session(response: Response):
    response.delete_cookie(COOKIE, path='/api/imports')


# ---------------------------------------------------------------- books
@router.get('/status')
def status(user: User = Depends(current_user), db: Session = Depends(get_db)):
    s = get_settings()
    return {'ai': ai.available(), 'ocr': ocr.available(), 'quotaMb': s.imports_quota_mb, 'usedMb': round(_used_bytes(db, user) / 2**20, 1),
            'inbox': user.role in ('teacher', 'admin') and s.inbox_dir.is_dir(), 'inboxPath': str(s.inbox_dir)}


@router.get('')
def list_books(all: bool = False, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if all and user.role == 'admin':
        rows = db.scalars(select(ImportedBook).order_by(ImportedBook.updated_at.desc())).all()
    else:
        teachers = select(Group.teacher_id).join(GroupMember).where(GroupMember.user_id == user.id)
        rows = db.scalars(select(ImportedBook).where(
            (ImportedBook.owner_id == user.id) | ((ImportedBook.share == 'class') & (ImportedBook.status == 'ready')
                                                  & ImportedBook.owner_id.in_(teachers))
        ).order_by(ImportedBook.updated_at.desc())).all()
    return [_summary(b, user) for b in rows]


class NewBook(BaseModel):
    title: str = Field(default='', max_length=200)


@router.post('', status_code=201)
def create_book(data: NewBook, user: User = Depends(current_user), db: Session = Depends(get_db)):
    b = ImportedBook(id=f'my-{secrets.token_hex(4)}', owner_id=user.id, title=data.title.strip())
    db.add(b); db.commit()
    (books_dir() / b.id).mkdir(parents=True, exist_ok=True)
    return {'id': b.id}


META = ('series', 'seriesTitle', 'title', 'titleEn', 'level', 'category', 'cefr', 'skills', 'publisher', 'free', 'unitWord')


@router.put('/{book_id}/book')
def save_structure(book_id: str, book: dict, user: User = Depends(current_user), db: Session = Depends(get_db)):
    b = _get(db, book_id, user, write=True)
    groups = book.get('groups')
    if not isinstance(groups, list) or not all(isinstance(g, dict) and isinstance(g.get('units'), list) for g in groups):
        raise HTTPException(422, 'book.groups must be a list of {title, units: [...]}')
    book['id'], book['source'] = b.id, 'import'
    raw = json.dumps(book, ensure_ascii=False)
    if len(raw) > 5_000_000:
        raise HTTPException(413, 'Book structure is too large')
    d = books_dir() / b.id
    d.mkdir(parents=True, exist_ok=True)
    (d / 'book.json').write_text(raw, encoding='utf-8')
    units = [u for g in groups for u in g['units']]
    meta = {k: book.get(k) for k in META}
    meta.update(units=len(units), tracks=len({t.get('id') for u in units for t in (u.get('tracks') or []) if isinstance(t, dict)}),
                cover='p/0001.webp' if (d / 'p' / '0001.webp').exists() or book.get('pageCount') else None)
    b.meta, b.title = json.dumps(meta, ensure_ascii=False), str(book.get('title') or b.title)[:200]
    b.size_bytes = _dir_size(d)
    db.commit()
    return _summary(b, user)


class BookPatch(BaseModel):
    share: str | None = Field(default=None, pattern='^(private|class)$')
    status: str | None = Field(default=None, pattern='^(draft|ready)$')


@router.patch('/{book_id}')
def patch_book(book_id: str, data: BookPatch, user: User = Depends(current_user), db: Session = Depends(get_db)):
    b = _get(db, book_id, user, write=True)
    if data.status == 'ready' and not (books_dir() / b.id / 'book.json').exists():
        raise HTTPException(409, 'The book structure is not saved yet')
    for field, value in data.model_dump(exclude_none=True).items():
        setattr(b, field, value)
    b.size_bytes = _dir_size(books_dir() / b.id)
    db.commit()
    return _summary(b, user)


@router.delete('/{book_id}', status_code=204)
def delete_book(book_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    b = _get(db, book_id, user, write=True)
    shutil.rmtree(books_dir() / b.id, ignore_errors=True)
    db.delete(b); db.commit()


@router.put('/{book_id}/files/{path:path}', status_code=204)
async def upload_file(book_id: str, path: str, request: Request, user: User = Depends(current_user), db: Session = Depends(get_db)):
    b = _get(db, book_id, user, write=True)
    if not FILE_PATH.match(path) or (path.startswith('a/') and Path(path).suffix.lower() not in AUDIO_EXT):
        raise HTTPException(422, 'Invalid file name')
    s = get_settings()
    room = s.imports_quota_mb * 2**20 - _used_bytes(db, user)
    dst = books_dir() / b.id / path
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_name(dst.name + '.part')
    size = 0
    try:
        with open(tmp, 'wb') as f:
            async for chunk in request.stream():
                size += len(chunk)
                if size > room:
                    raise HTTPException(413, f'Storage limit reached ({s.imports_quota_mb} MB per user)')
                f.write(chunk)
        tmp.replace(dst)
    finally:
        tmp.unlink(missing_ok=True)
    b.size_bytes = (b.size_bytes or 0) + size
    db.commit()


def _sniff(path: Path) -> str:
    head = path.open('rb').read(12)
    if head[:4] == b'RIFF' and head[8:12] == b'WEBP':
        return 'image/webp'
    if head[:3] == b'\xff\xd8\xff':
        return 'image/jpeg'
    if head[:8] == b'\x89PNG\r\n\x1a\n':
        return 'image/png'
    return mimetypes.guess_type(path.name)[0] or 'application/octet-stream'


@router.get('/{book_id}/book.json')
def get_structure(book_id: str, user: User = Depends(file_user), db: Session = Depends(get_db)):
    b = _get(db, book_id, user)
    f = books_dir() / b.id / 'book.json'
    if not f.exists():
        raise HTTPException(404, 'Book structure not saved yet')
    return {**json.loads(f.read_text(encoding='utf-8')), 'share': b.share, 'status': b.status, 'mine': b.owner_id == user.id,
            'owner': {'id': b.owner.id, 'name': b.owner.name}}


@router.get('/{book_id}/files/{path:path}')
def get_file(book_id: str, path: str, user: User = Depends(file_user), db: Session = Depends(get_db)):
    b = _get(db, book_id, user)
    f = books_dir() / b.id / path
    if not READ_PATH.match(path) or not f.is_file():
        raise HTTPException(404, 'File not found')
    return FileResponse(f, media_type=_sniff(f), headers={'Cache-Control': 'private, max-age=86400'})


@router.get('/{book_id}/clip/{path:path}')
def get_clip(book_id: str, path: str, s: float, e: float, user: User = Depends(file_user), db: Session = Depends(get_db)):
    """[s, e] of a track, cut exactly on the server (a word / example of a word book). A browser asked to play a piece
    of a long mp3 (#t=s,e) seeks only roughly in variable-bitrate files: the word starts late or with the word before.
    Cut once, then kept (c/)."""
    b = _get(db, book_id, user)
    f = books_dir() / b.id / path
    if not path.startswith('a/') or not READ_PATH.match(path) or not f.is_file() or not 0 <= s < e or e - s > 120:
        raise HTTPException(404, 'File not found')
    out = books_dir() / b.id / 'c' / f'{Path(path).stem}_{s:.2f}_{e:.2f}.mp3'
    if not out.is_file() or out.stat().st_mtime < f.stat().st_mtime:
        out.parent.mkdir(exist_ok=True)
        tmp = out.with_suffix('.part.mp3')
        r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{s:.3f}', '-i', str(f), '-t', f'{e - s:.3f}', '-ac', '1',
                            '-c:a', 'libmp3lame', '-b:a', '64k', str(tmp)], capture_output=True)
        if r.returncode or not tmp.is_file():
            raise HTTPException(500, 'Could not cut the clip')
        tmp.replace(out)
    return FileResponse(out, media_type='audio/mpeg', headers={'Cache-Control': 'private, max-age=604800'})


# ---------------------------------------------------------------- text recognition of scanned pages
@router.post('/{book_id}/ocr')
def start_ocr(book_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    b = _get(db, book_id, user, write=True)
    if not ocr.available():
        raise HTTPException(501, 'Text recognition is not installed on this server (backend/requirements-ocr.txt)')
    return ocr.start(books_dir() / b.id)


@router.get('/{book_id}/ocr')
def ocr_status(book_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return ocr.status(books_dir() / _get(db, book_id, user).id)


@router.post('/{book_id}/check-audio')
def start_audio_check(book_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Classify the book's tracks and check (repair) the audio of its words and examples, in the background."""
    b = _get(db, book_id, user, write=True)
    if not audio_check.available():
        raise HTTPException(501, 'Speech recognition is not installed on this server (.work/venv, see INSTRUCTION.md)')
    return audio_check.start(b.id)


@router.get('/{book_id}/check-audio')
def audio_check_status(book_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return audio_check.status(_get(db, book_id, user).id)


# ---------------------------------------------------------------- inbox folder (teachers / admins)
def _inbox_file(name: str) -> Path:
    root = get_settings().inbox_dir.resolve()
    f = (root / name).resolve()
    if root not in f.parents or not f.is_file() or f.suffix.lower() not in INBOX_EXT:
        raise HTTPException(404, 'File not found')
    return f


def _staff(user: User = Depends(file_user)) -> User:
    if user.role not in ('teacher', 'admin'):
        raise HTTPException(403, 'Insufficient permissions')
    return user


@router.get('/inbox/files')
def inbox(_: User = Depends(_staff)):
    root = get_settings().inbox_dir
    if not root.is_dir():
        return []
    return [{'name': str(f.relative_to(root)), 'size': f.stat().st_size}
            for f in sorted(root.rglob('*')) if f.is_file() and f.suffix.lower() in INBOX_EXT and not f.name.startswith('.')]


@router.get('/inbox/file')
def inbox_file(name: str, _: User = Depends(_staff)):
    f = _inbox_file(name)
    return FileResponse(f, media_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')


# ---------------------------------------------------------------- AI analysis
class AnalyzeIn(BaseModel):
    digest: str = Field(max_length=400_000)
    images: list[dict] = Field(default_factory=list, max_length=40)
    lang: str = 'en'


@router.post('/analyze')
def analyze(data: AnalyzeIn, _: User = Depends(current_user)):
    if not ai.available():
        raise HTTPException(501, 'AI analysis is not configured on this server (NIHONGO_ANTHROPIC_API_KEY)')
    images = [i for i in data.images if isinstance(i.get('page'), int) and isinstance(i.get('data'), str) and len(i['data']) < 1_500_000]
    try:
        return ai.analyze(data.digest, images, data.lang)
    except ai.AIError as e:
        raise HTTPException(502, str(e))
