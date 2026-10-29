"""Corrections of a word card's text, and pictures of words.

  • Text: the word, its reading, a translation (ru / uz / en), the example (and its kana) or its translation.
    A user fixes it for themselves (only in their account) or sends it for review («⚑», AudioFlag with `field`);
    the admin, the teachers and an imported book's owner fix it for everyone.
  • Pictures: a photo or a drawing of a word's meaning — the user's own, seen only by them.
"""
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..models import AudioFlag, TextFix, User, WordPicture
from ..security import current_user
from .audio import _can_fix_for_all, optional_user

router = APIRouter(prefix='/words', tags=['words'])
FIELDS = r'^(word|reading|tr\.(ru|uz|en)|ex\.(ja|kana|ru|uz|en))$'
IMAGE = {'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif'}
MAX_IMAGE = 3 * 2**20


def _fix_out(f: TextFix, user: User | None) -> dict:
    return {'id': f.id, 'target': f.target, 'field': f.field, 'scope': f.scope, 'value': f.value, 'label': f.label,
            'mine': bool(user) and f.user_id == user.id, 'created_at': f.created_at}


@router.get('/fixes')
def list_fixes(user: User | None = Depends(optional_user), db: Session = Depends(get_db)):
    """The corrections in force for this user: those for everyone, and their own (which win)."""
    q = select(TextFix).where(or_(TextFix.scope == 'global', TextFix.user_id == (user.id if user else -1)))
    return [_fix_out(f, user) for f in db.scalars(q) if f.scope == 'global' or (user and f.user_id == user.id)]


class TextFixIn(BaseModel):
    target: str = Field(max_length=300)
    field: str = Field(pattern=FIELDS)
    value: str = Field(max_length=2000)
    scope: str = Field('user', pattern='^(user|global)$')
    label: str = Field('', max_length=200)
    book_id: str = ''
    flag_id: int | None = None


@router.put('/fixes')
def save_fix(data: TextFixIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if data.scope == 'global' and not _can_fix_for_all(db, user, data.target, data.book_id):
        raise HTTPException(403, 'Only the admin, a teacher or the book’s owner fixes a word for everyone')
    if not data.value.strip() and data.field in ('word', 'reading'):
        raise HTTPException(400, 'Empty')
    q = select(TextFix).where(TextFix.target == data.target, TextFix.field == data.field, TextFix.scope == data.scope)
    if data.scope == 'user':
        q = q.where(TextFix.user_id == user.id)
    f = db.scalar(q)
    if f is None:
        f = TextFix(target=data.target, field=data.field, scope=data.scope, user_id=user.id)
        db.add(f)
    f.user_id, f.value, f.label = user.id, data.value.strip(), data.label
    if data.flag_id and data.scope == 'global':
        flag = db.get(AudioFlag, data.flag_id)
        if flag:
            flag.status, flag.resolved_by = 'fixed', user.id
    db.commit()
    return _fix_out(f, user)


@router.delete('/fixes/{fix_id}')
def revert_fix(fix_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """«Вернуть исходный»."""
    f = db.get(TextFix, fix_id)
    if f is None or (f.scope == 'user' and f.user_id != user.id):
        raise HTTPException(404, 'Correction not found')
    if f.scope == 'global' and f.user_id != user.id and user.role not in ('admin', 'teacher'):
        raise HTTPException(403, 'Only the admin, a teacher or who made it removes a correction for everyone')
    db.delete(f)
    db.commit()
    return {'ok': True}


# ---------------------------------------------------------------- pictures of words (the user's own)
def _picture_file(p: WordPicture):
    d = get_settings().data_dir / 'user_images' / str(p.user_id)
    d.mkdir(parents=True, exist_ok=True)
    return d / f'{p.id}{p.ext}'


def _pic_out(p: WordPicture) -> dict:
    return {'id': p.id, 'target': p.target, 'url': f'/api/words/pictures/{p.id}/file?v={int(p.created_at.timestamp())}'}


@router.get('/pictures')
def my_pictures(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return [_pic_out(p) for p in db.scalars(select(WordPicture).where(WordPicture.user_id == user.id))]


@router.put('/pictures')
async def put_picture(request: Request, target: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """The picture of a word (the body is the image; a new one replaces the old one)."""
    if not 0 < len(target) <= 300:
        raise HTTPException(400, 'Wrong word')
    mime = request.headers.get('content-type', '').split(';')[0].strip().lower()
    ext = IMAGE.get(mime)
    if not ext:
        raise HTTPException(415, 'Not an image (png, jpeg, webp, gif)')
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > MAX_IMAGE:
            raise HTTPException(413, 'The picture is too big (3 MB at most)')
    if not data:
        raise HTTPException(400, 'Empty')
    p = db.scalar(select(WordPicture).where(WordPicture.user_id == user.id, WordPicture.target == target))
    if p is None:
        p = WordPicture(user_id=user.id, target=target)
        db.add(p)
        db.flush()
    else:
        _picture_file(p).unlink(missing_ok=True)
    from ..models import utcnow
    p.ext, p.mime, p.size_bytes, p.created_at = ext, mime, len(data), utcnow()
    _picture_file(p).write_bytes(bytes(data))
    db.commit()
    return _pic_out(p)


@router.get('/pictures/{pic_id}/file')
def picture_file(pic_id: int, user: User | None = Depends(optional_user), db: Session = Depends(get_db)):
    p = db.get(WordPicture, pic_id)
    if p is None or user is None or p.user_id != user.id or not _picture_file(p).is_file():
        raise HTTPException(404, 'Picture not found')
    return FileResponse(_picture_file(p), media_type=p.mime, headers={'Cache-Control': 'private, max-age=86400'})


@router.delete('/pictures/{pic_id}')
def delete_picture(pic_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Removed for good (the file too)."""
    p = db.get(WordPicture, pic_id)
    if p is None or p.user_id != user.id:
        raise HTTPException(404, 'Picture not found')
    _picture_file(p).unlink(missing_ok=True)
    db.delete(p)
    db.commit()
    return {'ok': True}
