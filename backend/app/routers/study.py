"""Per-user study data: card progress, time controller heartbeats, quiz results, own stats."""
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..legacy_ids import new_id
from ..models import ACTIVITIES, CardProgress, QuizResult, TimeLog, User
from ..schemas import GuestTimeIn, HeartbeatIn, ProgressItem, QuizResultIn, QuizResultOut
from ..security import current_user
from ..stats import user_overview

router = APIRouter(tags=['study'])


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


@router.get('/progress', response_model=list[ProgressItem])
def get_progress(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return db.scalars(select(CardProgress).where(CardProgress.user_id == user.id)).all()


@router.put('/progress', response_model=list[ProgressItem])
def put_progress(items: list[ProgressItem], user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Upsert progress; for each word the most recently updated version wins (lets guests sync after login)."""
    if len(items) > 5000:
        raise HTTPException(413, 'Too many items')
    # a device that still has old position-based ids ("N1-j0647") sends them: store them under the word's own id
    renamed = {}
    for it in items:
        wid = new_id(it.word_id)
        if wid and (wid not in renamed or _aware(it.updated_at) > _aware(renamed[wid].updated_at)):
            renamed[wid] = it.model_copy(update={'word_id': wid})
    items = list(renamed.values())
    existing = {p.word_id: p for p in db.scalars(select(CardProgress).where(
        CardProgress.user_id == user.id, CardProgress.word_id.in_([i.word_id for i in items])))}
    for it in items:
        p = existing.get(it.word_id)
        if p is None:
            db.add(CardProgress(user_id=user.id, **it.model_dump()))
        elif _aware(it.updated_at) > _aware(p.updated_at):
            p.status, p.correct, p.wrong, p.updated_at = it.status, it.correct, it.wrong, it.updated_at
    db.commit()
    return db.scalars(select(CardProgress).where(CardProgress.user_id == user.id)).all()


@router.post('/progress/legacy-ids')
def legacy_ids(ids: list[str]) -> dict[str, str]:
    """For guests (no account): the current id of each old word id; '' = the word was removed."""
    if len(ids) > 10000:
        raise HTTPException(413, 'Too many ids')
    return {i: new_id(i) or '' for i in ids}


@router.post('/time/heartbeat')
def heartbeat(data: HeartbeatIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Credit study time. The client sends one heartbeat every ~15 s while the tab is visible and the user is active."""
    activity = data.activity if data.activity in ACTIVITIES else 'other'
    now = datetime.now(timezone.utc)
    cap = get_settings().max_heartbeat_seconds
    seconds = min(data.seconds, cap)
    if user.last_heartbeat_at is not None:
        # never credit more than the wall-clock time since the previous heartbeat (+ small tolerance)
        elapsed = (now - _aware(user.last_heartbeat_at)).total_seconds()
        seconds = int(max(0, min(seconds, elapsed + 5)))
    user.last_heartbeat_at = now
    if seconds > 0:
        log = db.scalar(select(TimeLog).where(TimeLog.user_id == user.id, TimeLog.day == date.today(),
                                              TimeLog.activity == activity, TimeLog.scope == data.scope))
        if log is None:
            db.add(TimeLog(user_id=user.id, day=date.today(), activity=activity, scope=data.scope, seconds=seconds))
        else:
            log.seconds += seconds
    db.commit()
    return {'credited': seconds}


@router.post('/time/import')
def import_guest_time(data: GuestTimeIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Time studied as a guest in this browser goes to the account. A day never gets more than 24 h, days in the
    future or more than a year back are ignored."""
    today = date.today()
    per_day: dict[date, int] = {}
    for r in db.execute(select(TimeLog.day, TimeLog.seconds).where(TimeLog.user_id == user.id)).all():
        per_day[r.day] = per_day.get(r.day, 0) + r.seconds
    credited = 0
    for row in data.rows:
        if row.day > today or (today - row.day).days > 366:
            continue
        seconds = min(row.seconds, 86400 - per_day.get(row.day, 0))
        if seconds <= 0:
            continue
        activity = row.activity if row.activity in ACTIVITIES else 'other'
        log = db.scalar(select(TimeLog).where(TimeLog.user_id == user.id, TimeLog.day == row.day,
                                              TimeLog.activity == activity, TimeLog.scope == row.scope))
        if log is None:
            db.add(TimeLog(user_id=user.id, day=row.day, activity=activity, scope=row.scope, seconds=seconds))
        else:
            log.seconds += seconds
        per_day[row.day] = per_day.get(row.day, 0) + seconds
        credited += seconds
    db.commit()
    return {'credited': credited}


@router.get('/me/stats')
def my_stats(days: int = 30, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return user_overview(db, user.id, max(1, min(days, 365)))


@router.post('/quiz/results', response_model=QuizResultOut, status_code=201)
def add_quiz_result(data: QuizResultIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if data.correct > data.total:
        raise HTTPException(422, 'correct > total')
    r = QuizResult(user_id=user.id, **data.model_dump())
    db.add(r); db.commit(); db.refresh(r)
    return r


@router.get('/quiz/results', response_model=list[QuizResultOut])
def list_quiz_results(limit: int = 20, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return db.scalars(select(QuizResult).where(QuizResult.user_id == user.id)
                      .order_by(QuizResult.created_at.desc()).limit(max(1, min(limit, 200)))).all()
