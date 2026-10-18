"""Teacher groups (classes): teachers create groups and follow their students; students join by invite code."""
import secrets

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Group, GroupMember, User
from ..schemas import GroupIn, JoinIn
from ..security import current_user, require_role
from ..stats import user_overview

router = APIRouter(prefix='/groups', tags=['groups'])
teacher_dep = require_role('teacher', 'admin')


def _code(db: Session) -> str:
    while True:
        code = secrets.token_hex(3).upper()
        if not db.scalar(select(Group).where(Group.invite_code == code)):
            return code


def _owned(db: Session, group_id: int, user: User) -> Group:
    g = db.get(Group, group_id)
    if g is None or (g.teacher_id != user.id and user.role != 'admin'):
        raise HTTPException(404, 'Group not found')
    return g


def _group_out(g: Group) -> dict:
    return {'id': g.id, 'name': g.name, 'invite_code': g.invite_code, 'teacher': {'id': g.teacher.id, 'name': g.teacher.name},
            'members': len(g.members), 'created_at': g.created_at}


@router.post('', status_code=201)
def create_group(data: GroupIn, user: User = Depends(teacher_dep), db: Session = Depends(get_db)):
    g = Group(name=data.name.strip(), teacher_id=user.id, invite_code=_code(db))
    db.add(g); db.commit(); db.refresh(g)
    return _group_out(g)


@router.get('/teaching')
def my_groups(user: User = Depends(teacher_dep), db: Session = Depends(get_db)):
    q = select(Group) if user.role == 'admin' else select(Group).where(Group.teacher_id == user.id)
    return [_group_out(g) for g in db.scalars(q.order_by(Group.created_at.desc()))]


@router.get('/teaching/{group_id}')
def group_detail(group_id: int, days: int = 30, user: User = Depends(teacher_dep), db: Session = Depends(get_db)):
    g = _owned(db, group_id, user)
    members = []
    for m in g.members:
        ov = user_overview(db, m.user_id, days)
        members.append({'id': m.user.id, 'name': m.user.name, 'email': m.user.email, 'joined_at': m.joined_at,
                        'time_total': ov['time']['total'], 'time_today': ov['time']['today'],
                        'by_activity': ov['time']['by_activity'], 'progress': ov['progress'], 'quiz': ov['quiz']})
    return {**_group_out(g), 'students': members}


@router.get('/teaching/{group_id}/students/{student_id}')
def student_detail(group_id: int, student_id: int, days: int = 30, user: User = Depends(teacher_dep), db: Session = Depends(get_db)):
    g = _owned(db, group_id, user)
    if not any(m.user_id == student_id for m in g.members):
        raise HTTPException(404, 'Student not in group')
    s = db.get(User, student_id)
    return {'id': s.id, 'name': s.name, 'email': s.email, **user_overview(db, student_id, days)}


@router.delete('/teaching/{group_id}', status_code=204)
def delete_group(group_id: int, user: User = Depends(teacher_dep), db: Session = Depends(get_db)):
    db.delete(_owned(db, group_id, user)); db.commit()


@router.delete('/teaching/{group_id}/students/{student_id}', status_code=204)
def remove_student(group_id: int, student_id: int, user: User = Depends(teacher_dep), db: Session = Depends(get_db)):
    _owned(db, group_id, user)
    m = db.get(GroupMember, (group_id, student_id))
    if m:
        db.delete(m); db.commit()


@router.post('/join')
def join_group(data: JoinIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    g = db.scalar(select(Group).where(Group.invite_code == data.code.strip().upper()))
    if g is None:
        raise HTTPException(404, 'Invalid code')
    if db.get(GroupMember, (g.id, user.id)) is None:
        db.add(GroupMember(group_id=g.id, user_id=user.id)); db.commit()
    return _group_out(g)


@router.get('/mine')
def joined_groups(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(GroupMember).where(GroupMember.user_id == user.id)).all()
    return [_group_out(m.group) for m in rows]


@router.post('/{group_id}/leave', status_code=204)
def leave_group(group_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    m = db.get(GroupMember, (group_id, user.id))
    if m:
        db.delete(m); db.commit()
