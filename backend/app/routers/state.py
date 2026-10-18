"""Synced study state for the textbook modules (grammar / reading / listening)."""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import StudyState, User
from ..schemas import StateItem
from ..security import current_user

router = APIRouter(prefix='/state', tags=['state'])


@router.get('', response_model=list[StateItem])
def get_state(prefix: str = '', user: User = Depends(current_user), db: Session = Depends(get_db)):
    q = select(StudyState).where(StudyState.user_id == user.id)
    if prefix:
        q = q.where(StudyState.key.startswith(prefix))
    return db.scalars(q).all()


@router.put('', response_model=list[StateItem])
def put_state(items: list[StateItem], user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Upsert; for each key the most recently updated version wins. Returns the stored versions of the sent keys."""
    if len(items) > 2000:
        raise HTTPException(413, 'Too many items')
    keys = [i.key for i in items]
    existing = {s.key: s for s in db.scalars(select(StudyState).where(StudyState.user_id == user.id, StudyState.key.in_(keys)))}
    for it in items:
        s = existing.get(it.key)
        if s is None:
            s = StudyState(user_id=user.id, key=it.key, value=it.value, updated_at=it.updated_at)
            db.add(s); existing[it.key] = s
        else:
            cur = s.updated_at if s.updated_at.tzinfo else s.updated_at.replace(tzinfo=it.updated_at.tzinfo)
            if it.updated_at > cur:
                s.value, s.updated_at = it.value, it.updated_at
    db.commit()
    return [existing[k] for k in dict.fromkeys(keys)]
