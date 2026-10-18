from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Group, QuizResult, TimeLog, User
from ..schemas import AdminUserPatch, UserOut
from ..security import require_role
from ..stats import user_overview

router = APIRouter(prefix='/admin', tags=['admin'])
admin_dep = require_role('admin')


@router.get('/stats')
def site_stats(_: User = Depends(admin_dep), db: Session = Depends(get_db)):
    roles = dict(db.execute(select(User.role, func.count()).group_by(User.role)).all())
    week = date.today() - timedelta(days=6)
    active = db.scalar(select(func.count(func.distinct(TimeLog.user_id))).where(TimeLog.day >= week))
    total_time = db.scalar(select(func.coalesce(func.sum(TimeLog.seconds), 0)))
    by_activity = dict(db.execute(select(TimeLog.activity, func.sum(TimeLog.seconds)).group_by(TimeLog.activity)).all())
    return {'users': sum(roles.values()), 'roles': roles, 'active_7d': active, 'total_time': total_time,
            'by_activity': by_activity, 'groups': db.scalar(select(func.count(Group.id))),
            'quizzes': db.scalar(select(func.count(QuizResult.id)))}


@router.get('/users')
def list_users(search: str = '', limit: int = 100, offset: int = 0, _: User = Depends(admin_dep), db: Session = Depends(get_db)):
    q = select(User)
    if search:
        like = f'%{search.lower()}%'
        q = q.where(or_(func.lower(User.email).like(like), func.lower(User.name).like(like)))
    users = db.scalars(q.order_by(User.created_at.desc()).limit(min(limit, 500)).offset(offset)).all()
    time = dict(db.execute(select(TimeLog.user_id, func.sum(TimeLog.seconds)).group_by(TimeLog.user_id)).all())
    return [{**UserOut.model_validate(u).model_dump(), 'time_total': time.get(u.id, 0)} for u in users]


@router.get('/users/{user_id}')
def user_detail(user_id: int, _: User = Depends(admin_dep), db: Session = Depends(get_db)):
    u = db.get(User, user_id)
    if u is None:
        raise HTTPException(404, 'User not found')
    return {**UserOut.model_validate(u).model_dump(), **user_overview(db, u.id)}


@router.patch('/users/{user_id}', response_model=UserOut)
def update_user(user_id: int, data: AdminUserPatch, admin: User = Depends(admin_dep), db: Session = Depends(get_db)):
    u = db.get(User, user_id)
    if u is None:
        raise HTTPException(404, 'User not found')
    if u.id == admin.id and (data.role not in (None, 'admin') or data.is_active is False):
        raise HTTPException(400, 'You cannot demote or block yourself')
    for field, value in data.model_dump(exclude_none=True).items():
        setattr(u, field, value)
    db.commit(); db.refresh(u)
    return u


@router.delete('/users/{user_id}', status_code=204)
def delete_user(user_id: int, admin: User = Depends(admin_dep), db: Session = Depends(get_db)):
    if user_id == admin.id:
        raise HTTPException(400, 'You cannot delete yourself')
    u = db.get(User, user_id)
    if u:
        db.delete(u); db.commit()
