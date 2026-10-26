"""Own kanji cards («Словарь → Мои кандзи»), kept in the account. A guest keeps them in the browser; signing up
brings them here (POST /cards/own/import)."""
import json

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import OwnCard, User, UserAudio
from ..security import current_user

router = APIRouter(prefix='/cards/own', tags=['cards'])
MAX_CARDS = 5000


class CardIn(BaseModel):
    word: str = Field(min_length=1, max_length=60)
    reading: str = Field('', max_length=120)
    example: str = Field('', max_length=400)
    example_reading: str = Field('', max_length=600)
    tr: dict[str, str] = Field(default_factory=dict)
    example_tr: dict[str, str] = Field(default_factory=dict)
    level: str = Field('N5', pattern='^N[1-5]$')
    audio_id: int | None = None


def _texts(d: dict[str, str]) -> str:
    return json.dumps({k: v[:400] for k, v in d.items() if k in ('ru', 'uz', 'en') and v}, ensure_ascii=False)


def _out(c: OwnCard) -> dict:
    return {'id': c.id, 'word': c.word, 'reading': c.reading, 'example': c.example, 'example_reading': c.example_reading,
            'tr': json.loads(c.tr or '{}'), 'example_tr': json.loads(c.example_tr or '{}'), 'level': c.level,
            'audio': f'/api/audio/mine/{c.audio_id}/file' if c.audio_id else None, 'audio_id': c.audio_id,
            'created_at': c.created_at, 'updated_at': c.updated_at}


def _fill(db: Session, user: User, c: OwnCard, data: CardIn):
    if data.audio_id is not None:
        a = db.get(UserAudio, data.audio_id)
        if a is None or a.user_id != user.id:
            raise HTTPException(400, 'Recording not found')
    c.word, c.reading, c.example, c.example_reading = data.word.strip(), data.reading.strip(), data.example.strip(), data.example_reading.strip()
    c.tr, c.example_tr, c.level, c.audio_id = _texts(data.tr), _texts(data.example_tr), data.level, data.audio_id


def _room(db: Session, user: User, n: int):
    have = len(db.scalars(select(OwnCard.id).where(OwnCard.user_id == user.id)).all())
    if have + n > MAX_CARDS:
        raise HTTPException(413, f'{MAX_CARDS} cards at most')


@router.get('')
def list_cards(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return [_out(c) for c in db.scalars(select(OwnCard).where(OwnCard.user_id == user.id).order_by(OwnCard.id))]


@router.post('', status_code=201)
def add_card(data: CardIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _room(db, user, 1)
    c = OwnCard(user_id=user.id)
    _fill(db, user, c, data)
    db.add(c)
    db.commit()
    return _out(c)


@router.post('/import')
def import_cards(cards: list[CardIn], user: User = Depends(current_user), db: Session = Depends(get_db)):
    """The cards a guest made in the browser, brought into the account after signing up / in."""
    _room(db, user, len(cards))
    out = []
    for data in cards:
        c = OwnCard(user_id=user.id)
        _fill(db, user, c, data.model_copy(update={'audio_id': None}))
        db.add(c)
        out.append(c)
    db.commit()
    return [_out(c) for c in out]


def _mine(db: Session, user: User, card_id: int) -> OwnCard:
    c = db.get(OwnCard, card_id)
    if c is None or c.user_id != user.id:
        raise HTTPException(404, 'Card not found')
    return c


@router.put('/{card_id}')
def edit_card(card_id: int, data: CardIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    c = _mine(db, user, card_id)
    _fill(db, user, c, data)
    db.commit()
    return _out(c)


@router.delete('/{card_id}')
def delete_card(card_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """The card is removed; its voice stays in «Мои записи» (deleted there, if wanted)."""
    db.delete(_mine(db, user, card_id))
    db.commit()
    return {'ok': True}
