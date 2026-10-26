import shutil
import subprocess

import pytest

from tests.test_imports import BOOK, admin


def _mp3(seconds=3):
    return subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', f'sine=frequency=440:duration={seconds}', '-ac', '1',
                           '-c:a', 'libmp3lame', '-f', 'mp3', '-'], capture_output=True, check=True).stdout


def test_recordings_kept_and_deleted(client, make_user):
    me, other = make_user('rec@example.com'), make_user('rec2@example.com')
    a = client.post('/api/audio/mine?label=моё', headers={**me, 'Content-Type': 'audio/webm'}, content=b'\x1aE\xdf\xa3webm').json()
    assert a['label'] == 'моё' and a['size'] == 8
    assert client.post('/api/audio/mine', headers={**me, 'Content-Type': 'text/plain'}, content=b'x').status_code == 415
    assert [x['id'] for x in client.get('/api/audio/mine', headers=me).json()] == [a['id']]
    assert client.get(a['url'], headers=me).status_code == 200
    assert client.get(a['url'], headers=other).status_code == 404  # private
    # a correction for oneself that plays it, then the recording deleted: the correction goes with it
    fix = client.put('/api/audio/fixes', headers=me, json={'target': 'dict:N5-w1:word', 'kind': 'file', 'audio_id': a['id']}).json()
    assert fix['scope'] == 'user'
    assert [f['target'] for f in client.get('/api/audio/fixes', headers=me).json()] == ['dict:N5-w1:word']
    assert client.get('/api/audio/fixes', headers=other).json() == []  # only in my account
    assert client.delete(f"/api/audio/mine/{a['id']}", headers=me).json() == {'ok': True, 'fixes_removed': 1}
    assert client.get('/api/audio/mine', headers=me).json() == []
    assert client.get('/api/audio/fixes', headers=me).json() == []


@pytest.mark.skipif(not shutil.which('ffmpeg'), reason='ffmpeg is not installed (it cuts the clips)')
def test_flag_review_and_fix_for_everyone(client, make_user):
    owner, student = make_user('bookowner@example.com'), make_user('student9@example.com')
    bid = client.post('/api/imports', headers=owner, json={'title': 'draft'}).json()['id']
    client.put(f'/api/imports/{bid}/files/a/01.mp3', headers=owner, content=_mp3())
    client.put(f'/api/imports/{bid}/book', headers=owner, json=BOOK)
    target = f"book:{BOOK['title']}:3:word"
    # the exact clip: cut on the server
    r = client.get(f'/api/imports/{bid}/clip/a/01.mp3?s=0.5&e=1.5', headers=owner)
    assert r.status_code == 200 and r.headers['content-type'] == 'audio/mpeg' and len(r.content) > 1000
    assert client.get(f'/api/imports/{bid}/clip/a/01.mp3?s=2&e=1', headers=owner).status_code == 404
    # a student sends it for review; a stranger cannot fix it for everyone
    flag = client.post('/api/audio/flags', headers=student, json={'target': target, 'book_id': bid, 'label': '時', 'note': 'сдвиг'}).json()
    assert flag['status'] == 'open'
    assert client.get('/api/audio/flags', headers=student).json() == []
    assert client.put('/api/audio/fixes', headers=student, json={'target': target, 'scope': 'global', 'kind': 'clip', 'src': 'a/01.mp3',
                                                                  'start': 0.4, 'end': 1.2, 'book_id': bid}).status_code == 403
    # the book's owner sees it and fixes it for everyone: everybody (a guest too) gets it
    assert [f['id'] for f in client.get('/api/audio/flags', headers=owner).json()] == [flag['id']]
    fix = client.put('/api/audio/fixes', headers=owner, json={'target': target, 'scope': 'global', 'kind': 'clip', 'src': 'a/01.mp3',
                                                              'start': 0.4, 'end': 1.2, 'book_id': bid, 'flag_id': flag['id']}).json()
    assert client.get('/api/audio/flags', headers=owner).json() == []
    assert any(f['id'] == fix['id'] for f in client.get('/api/audio/fixes').json())
    assert any(f['id'] == fix['id'] for f in client.get('/api/audio/fixes', headers=student).json())
    # the admin sees every review; «вернуть исходный»
    assert client.get('/api/audio/flags?status=all', headers=admin(client)).status_code == 200
    assert client.delete(f"/api/audio/fixes/{fix['id']}", headers=student).status_code == 403
    assert client.delete(f"/api/audio/fixes/{fix['id']}", headers=owner).json() == {'ok': True}


def test_own_cards(client, make_user):
    me, other = make_user('cards@example.com'), make_user('cards2@example.com')
    a = client.post('/api/audio/mine?label=声', headers={**me, 'Content-Type': 'audio/webm'}, content=b'\x1aE\xdf\xa3voice').json()
    c = client.post('/api/cards/own', headers=me, json={'word': '桜', 'reading': 'さくら', 'example': '桜が咲く。', 'level': 'N4',
                                                       'tr': {'ru': 'сакура', 'uz': 'sakura', 'en': 'cherry blossom', 'xx': 'no'},
                                                       'audio_id': a['id']}).json()
    assert (c['word'], c['level'], c['tr']) == ('桜', 'N4', {'ru': 'сакура', 'uz': 'sakura', 'en': 'cherry blossom'})
    assert c['audio'] == f"/api/audio/mine/{a['id']}/file"
    assert client.get(c['audio'], headers=me).status_code == 200
    assert client.post('/api/cards/own', headers=other, json={'word': '桜', 'audio_id': a['id']}).status_code == 400  # not theirs
    assert client.put(f"/api/cards/own/{c['id']}", headers=other, json={'word': 'x'}).status_code == 404
    e = client.put(f"/api/cards/own/{c['id']}", headers=me, json={'word': '桜', 'reading': 'さくら', 'level': 'N5'}).json()
    assert e['level'] == 'N5' and e['audio'] is None
    # a guest's cards brought into the account
    got = client.post('/api/cards/own/import', headers=me, json=[{'word': '山', 'reading': 'やま'}, {'word': '川', 'reading': 'かわ'}]).json()
    assert [x['word'] for x in got] == ['山', '川']
    assert [x['word'] for x in client.get('/api/cards/own', headers=me).json()] == ['桜', '山', '川']
    assert client.get('/api/cards/own', headers=other).json() == []
    assert client.delete(f"/api/cards/own/{c['id']}", headers=me).json() == {'ok': True}
    assert len(client.get('/api/cards/own', headers=me).json()) == 2
