"""Textbook library settings: admins can hide books from the student library (the files stay on disk)."""
import json
import re

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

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
