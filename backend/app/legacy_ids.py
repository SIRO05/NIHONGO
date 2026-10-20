"""Word ids of the free vocabulary used to be positions ("N1-j0647"); when a list changed, marks moved to the
neighbouring word. Ids are now the JMdict entry ("N1-w1578720"). This moves old marks to their own word."""
import re
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import CardProgress

OLD_ID = re.compile(r'^N[1-5]-j\d{4}$')


@lru_cache
def legacy_map() -> dict[str, str]:
    """old id → new id ('' = the word was removed)."""
    rows = (line.rstrip('\n').split('\t') for line in open(Path(__file__).with_name('legacy_ids.tsv'), encoding='utf-8')
            if line.strip() and not line.startswith('#'))
    return {old: new for old, new in rows}


def new_id(word_id: str) -> str | None:
    """The current id for `word_id`; None when that word no longer exists."""
    if not OLD_ID.match(word_id):
        return word_id
    return legacy_map().get(word_id) or None


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def migrate_progress(db: Session) -> int:
    """Rename old ids in the database (on startup). If a user already has the new id, the newer mark wins."""
    old = db.scalars(select(CardProgress).where(CardProgress.word_id.like('N_-j%'))).all()
    moved = 0
    for p in old:
        if not OLD_ID.match(p.word_id):
            continue
        target = new_id(p.word_id)
        if target:
            have = db.get(CardProgress, (p.user_id, target))
            if have is None:
                db.add(CardProgress(user_id=p.user_id, word_id=target, status=p.status, correct=p.correct,
                                    wrong=p.wrong, updated_at=p.updated_at))
            elif _aware(p.updated_at) > _aware(have.updated_at):
                have.status, have.correct, have.wrong, have.updated_at = p.status, p.correct, p.wrong, p.updated_at
        db.delete(p)
        moved += 1
    db.commit()
    return moved
