from datetime import datetime, timedelta, timezone

from app.db import SessionLocal
from app.models import User


def test_register_login_me(client, make_user):
    h = make_user('alice@example.com', name='Alice')
    me = client.get('/api/auth/me', headers=h).json()
    assert me['name'] == 'Alice' and me['role'] == 'student'
    assert client.post('/api/auth/login', json={'email': 'alice@example.com', 'password': 'bad'}).status_code == 401
    assert client.get('/api/auth/me').status_code == 401
    r = client.patch('/api/auth/me', headers=h, json={'ui_lang': 'uz', 'trans_lang': 'en'}).json()
    assert (r['ui_lang'], r['trans_lang']) == ('uz', 'en')


def test_heartbeat_is_capped_by_wall_clock(client, make_user):
    h = make_user('timer@example.com')
    assert client.post('/api/time/heartbeat', headers=h, json={'activity': 'kanji_cards', 'scope': 'N3-1-1', 'seconds': 15}).json()['credited'] == 15
    # an immediate second heartbeat cannot claim another 60 s
    assert client.post('/api/time/heartbeat', headers=h, json={'activity': 'kanji_cards', 'scope': 'N3-1-1', 'seconds': 60}).json()['credited'] <= 6
    client.post('/api/time/heartbeat', headers=h, json={'activity': 'unknown-thing', 'seconds': 5})
    stats = client.get('/api/me/stats', headers=h).json()['time']
    assert stats['by_scope']['N3-1-1']['activities']['kanji_cards'] >= 15
    assert 'other' in stats['by_activity'] and stats['total'] == sum(stats['by_activity'].values())


def test_progress_latest_wins(client, make_user):
    h = make_user('prog@example.com')
    now = datetime.now(timezone.utc)
    client.put('/api/progress', headers=h, json=[{'word_id': 'N3-0001', 'status': 'known', 'updated_at': now.isoformat()}])
    older = (now - timedelta(days=1)).isoformat()
    rows = client.put('/api/progress', headers=h, json=[{'word_id': 'N3-0001', 'status': 'learning', 'updated_at': older},
                                                         {'word_id': 'N2-0005', 'status': 'learning', 'updated_at': older}]).json()
    by_id = {r['word_id']: r['status'] for r in rows}
    assert by_id == {'N3-0001': 'known', 'N2-0005': 'learning'}
    assert client.get('/api/me/stats', headers=h).json()['progress'] == {'N3': {'known': 1, 'learning': 0}, 'N2': {'known': 0, 'learning': 1}}


def test_old_word_ids_move_to_their_word(client, make_user):
    """N1-j0647 was 乳; after 36 junk rows were removed the position changed, the mark must stay on 乳."""
    from app.db import SessionLocal
    from app.legacy_ids import migrate_progress
    from app.models import CardProgress, User
    h = make_user('legacy@example.com')
    now = datetime.now(timezone.utc)
    rows = client.put('/api/progress', headers=h, json=[
        {'word_id': 'N1-j0647', 'status': 'known', 'updated_at': now.isoformat()},
        {'word_id': 'N1-j2228', 'status': 'known', 'updated_at': now.isoformat()},  # 頃 けい — removed
    ]).json()
    assert [(r['word_id'], r['status']) for r in rows] == [('N1-w1464980', 'known')]
    assert client.post('/api/progress/legacy-ids', json=['N1-j0647', 'N1-j2228', 'N3-0001']).json() == \
        {'N1-j0647': 'N1-w1464980', 'N1-j2228': '', 'N3-0001': 'N3-0001'}
    with SessionLocal() as db:  # rows written by an older server are renamed on startup
        uid = db.query(User).filter_by(email='legacy@example.com').one().id
        db.add(CardProgress(user_id=uid, word_id='N1-j2229', status='learning', updated_at=now))  # 溝 → みぞ
        db.commit()
        assert migrate_progress(db) == 1
        assert {p.word_id for p in db.query(CardProgress).filter_by(user_id=uid)} == {'N1-w1464980', 'N1-w1578720'}


def test_teacher_groups_flow(client, make_user):
    teacher = make_user('teacher@example.com', name='Sensei')
    student = make_user('student@example.com', name='Taro')
    assert client.post('/api/groups', headers=student, json={'name': 'x'}).status_code == 403
    with SessionLocal() as db:
        db.query(User).filter_by(email='teacher@example.com').update({'role': 'teacher'}); db.commit()
    g = client.post('/api/groups', headers=teacher, json={'name': 'N3 class'}).json()
    assert client.post('/api/groups/join', headers=student, json={'code': g['invite_code'].lower()}).status_code == 200
    client.post('/api/time/heartbeat', headers=student, json={'activity': 'quiz', 'scope': 'N3-1-2', 'seconds': 20})
    detail = client.get(f"/api/groups/teaching/{g['id']}", headers=teacher).json()
    assert detail['students'][0]['name'] == 'Taro' and detail['students'][0]['by_activity']['quiz'] == 20
    sid = detail['students'][0]['id']
    assert client.get(f"/api/groups/teaching/{g['id']}/students/{sid}", headers=teacher).json()['time']['total'] == 20
    other = make_user('other-teacher@example.com')
    assert client.get(f"/api/groups/teaching/{g['id']}", headers=other).status_code == 403


def test_admin(client, make_user):
    r = client.post('/api/auth/login', json={'email': 'admin@example.com', 'password': 'adminpass'})
    admin = {'Authorization': f"Bearer {r.json()['token']}"}
    user = make_user('promote@example.com')
    assert client.get('/api/admin/stats', headers=user).status_code == 403
    stats = client.get('/api/admin/stats', headers=admin).json()
    assert stats['users'] >= 2
    uid = next(u['id'] for u in client.get('/api/admin/users?search=promote', headers=admin).json())
    assert client.patch(f'/api/admin/users/{uid}', headers=admin, json={'role': 'teacher'}).json()['role'] == 'teacher'
    assert client.patch(f'/api/admin/users/{uid}', headers=admin, json={'is_active': False}).status_code == 200
    assert client.get('/api/auth/me', headers=user).status_code == 401
    me = client.get('/api/auth/me', headers=admin).json()
    assert client.patch(f"/api/admin/users/{me['id']}", headers=admin, json={'role': 'student'}).status_code == 400


def test_quiz_results(client, make_user):
    h = make_user('quiz@example.com')
    assert client.post('/api/quiz/results', headers=h, json={'scope': 'N3-1-1', 'mode': 'meaning', 'total': 5, 'correct': 6}).status_code == 422
    client.post('/api/quiz/results', headers=h, json={'scope': 'N3-1-1', 'mode': 'meaning', 'total': 10, 'correct': 7, 'duration_sec': 60})
    assert client.get('/api/quiz/results', headers=h).json()[0]['correct'] == 7
    assert client.get('/api/me/stats', headers=h).json()['quiz'] == {'quizzes': 1, 'questions': 10, 'correct': 7}


def test_study_state_sync(client, make_user):
    h = make_user('state@example.com')
    now = datetime.now(timezone.utc)
    old = (now - timedelta(hours=1)).isoformat()
    r = client.put('/api/state', headers=h, json=[{'key': 'unit:irodori-starter:L01', 'value': '{"status":"done"}', 'updated_at': now.isoformat()},
                                               {'key': 'srs:g1', 'value': '{"due":1}', 'updated_at': now.isoformat()}])
    assert r.status_code == 200 and len(r.json()) == 2
    client.put('/api/state', headers=h, json=[{'key': 'unit:irodori-starter:L01', 'value': '{"status":"new"}', 'updated_at': old}])
    rows = client.get('/api/state?prefix=unit:', headers=h).json()
    assert [(x['key'], x['value']) for x in rows] == [('unit:irodori-starter:L01', '{"status":"done"}')]
    other = make_user('state2@example.com')
    assert client.get('/api/state', headers=other).json() == []


def test_hidden_books(client, make_user):
    r = client.post('/api/auth/login', json={'email': 'admin@example.com', 'password': 'adminpass'})
    admin = {'Authorization': f"Bearer {r.json()['token']}"}
    user = make_user('lib@example.com')
    assert client.put('/api/admin/library/hidden', headers=user, json=['jlpt-n1']).status_code == 403
    assert client.put('/api/admin/library/hidden', headers=admin, json=['../x']).status_code == 422
    assert client.put('/api/admin/library/hidden', headers=admin, json=['jlpt-n1', 'buddy-n3', 'jlpt-n1']).json() == ['buddy-n3', 'jlpt-n1']
    assert client.get('/api/library/hidden').json() == ['buddy-n3', 'jlpt-n1']
    client.put('/api/admin/library/hidden', headers=admin, json=[])
    assert client.get('/api/library/hidden').json() == []


def test_guest_time_moves_to_the_account(client, make_user):
    from datetime import date, timedelta
    h = make_user('guest-time@example.com')
    today = date.today()
    rows = [{'day': today.isoformat(), 'activity': 'listening', 'scope': 'my-x', 'seconds': 600},
            {'day': (today - timedelta(days=1)).isoformat(), 'activity': 'reading', 'scope': '', 'seconds': 90000},  # > a day
            {'day': (today + timedelta(days=3)).isoformat(), 'activity': 'reading', 'scope': '', 'seconds': 50}]  # future
    assert client.post('/api/time/import', headers=h, json={'rows': rows}).json()['credited'] == 600 + 86400  # yesterday: cut to 24 h
    stats = client.get('/api/me/stats', headers=h).json()['time']
    assert stats['by_scope']['my-x']['activities']['listening'] == 600 and stats['today'] == 600
    assert client.post('/api/time/import', json={'rows': rows}).status_code == 401
