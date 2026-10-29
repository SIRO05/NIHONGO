"""Textbook library settings: admins can hide books from the student library (the files stay on disk)."""
import json
import re

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from .. import clips
from ..config import BACKEND_DIR, get_settings

from ..db import get_db
from ..models import SiteSetting, User
from ..security import require_role

router = APIRouter(tags=['library'])
BOOK_ID = re.compile(r'^[a-z0-9][a-z0-9-]{0,59}$')


def _hidden(db: Session) -> list[str]:
    s = db.get(SiteSetting, 'hidden_books')
    return json.loads(s.value) if s else []


@router.get('/library/hidden', response_model=list[str])
def hidden_books(db: Session = Depends(get_db)):
    return _hidden(db)


@router.put('/admin/library/hidden', response_model=list[str])
def set_hidden_books(ids: list[str], _: User = Depends(require_role('admin')), db: Session = Depends(get_db)):
    if len(ids) > 500 or not all(BOOK_ID.match(i) for i in ids):
        raise HTTPException(422, 'Invalid book ids')
    value = json.dumps(sorted(set(ids)))
    s = db.get(SiteSetting, 'hidden_books')
    if s is None:
        db.add(SiteSetting(key='hidden_books', value=value))
    else:
        s.value = value
    db.commit()
    return _hidden(db)


CONTENT = BACKEND_DIR.parent / 'frontend' / 'public' / 'content' / 'books'
AUDIO = re.compile(r'^a/[A-Za-z0-9._-]{1,80}$')


@router.get('/content/clip/{book_id}/{path:path}')
def content_clip(book_id: str, path: str, s: float, e: float):
    """A piece of a track of a book built into the site (or tracks joined), cut exactly: the corrected clips of the
    library's books. Their files are public like the books themselves."""
    if not BOOK_ID.match(book_id):
        raise HTTPException(404, 'File not found')
    root = CONTENT / book_id
    out = clips.cut(clips.sources(root, path, lambda p: bool(AUDIO.match(p))), s, e,
                    get_settings().data_dir / 'clip_cache' / book_id)
    return FileResponse(out, media_type='audio/mpeg', headers={'Cache-Control': 'public, max-age=604800'})
