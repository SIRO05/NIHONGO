"""Aggregations shared by the student dashboard, teacher panel and admin panel."""
import re
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import CardProgress, QuizResult, TimeLog


def time_summary(db: Session, user_id: int, days: int = 30) -> dict:
    rows = db.execute(select(TimeLog.day, TimeLog.activity, TimeLog.scope, TimeLog.seconds).where(TimeLog.user_id == user_id)).all()
    since = date.today() - timedelta(days=days - 1)
    total, by_activity, by_scope, by_day = 0, {}, {}, {}
    today = 0
    for day, activity, scope, sec in rows:
        total += sec
        by_activity[activity] = by_activity.get(activity, 0) + sec
        if scope:
            s = by_scope.setdefault(scope, {'total': 0, 'activities': {}})
            s['total'] += sec
            s['activities'][activity] = s['activities'].get(activity, 0) + sec
        if day >= since:
            by_day[day.isoformat()] = by_day.get(day.isoformat(), 0) + sec
        if day == date.today():
            today += sec
    return {'total': total, 'today': today, 'by_activity': by_activity, 'by_scope': by_scope,
            'by_day': [{'day': (since + timedelta(d)).isoformat(), 'seconds': by_day.get((since + timedelta(d)).isoformat(), 0)}
                       for d in range(days)]}


def progress_summary(db: Session, user_id: int) -> dict:
    rows = db.execute(select(CardProgress.word_id, CardProgress.status).where(CardProgress.user_id == user_id)).all()
    out = {}
    for wid, status in rows:
        # the dictionary by level (N3-w1234), one's own cards (own-5), a word book's own words (my-3f9a1c2b-12)
        lv = wid.split('-')[0] if re.match(r'^N[1-5]-', wid) else 'own' if wid.startswith('own-') else re.sub(r'-\d+$', '', wid)
        d = out.setdefault(lv, {'known': 0, 'learning': 0})
        if status in d:
            d[status] += 1
    return out


def quiz_summary(db: Session, user_id: int) -> dict:
    n, total, correct = db.execute(select(func.count(QuizResult.id), func.coalesce(func.sum(QuizResult.total), 0),
                                          func.coalesce(func.sum(QuizResult.correct), 0)).where(QuizResult.user_id == user_id)).one()
    return {'quizzes': n, 'questions': total, 'correct': correct}


def user_overview(db: Session, user_id: int, days: int = 30) -> dict:
    return {'time': time_summary(db, user_id, days), 'progress': progress_summary(db, user_id), 'quiz': quiz_summary(db, user_id)}
