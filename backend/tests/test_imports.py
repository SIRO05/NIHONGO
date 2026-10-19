import json
import os
from pathlib import Path

import pytest

from app import ai

BOOK = {'title': '新完全マスター 文法 N3', 'level': 'N3', 'category': 'grammar', 'skills': ['grammar'], 'pageCount': 3,
        'groups': [{'title': '第1部', 'units': [{'id': 'U01', 'label': '1課', 'title': '時', 'pages': [1, 2], 'skills': ['grammar'],
                                               'tracks': [{'id': '01', 'file': 'a/01.mp3'}]}]}]}


def admin(client):
    r = client.post('/api/auth/login', json={'email': 'admin@example.com', 'password': 'adminpass'})
    return {'Authorization': f"Bearer {r.json()['token']}"}


def test_import_flow_and_privacy(client, make_user):
    owner = make_user('owner@example.com')
    other = make_user('other@example.com')
    bid = client.post('/api/imports', headers=owner, json={'title': 'draft'}).json()['id']
    assert bid.startswith('my-')
    assert client.put(f'/api/imports/{bid}/files/p/0001.webp', headers=owner, content=b'RIFF\0\0\0\0WEBPdata').status_code == 204
    assert client.put(f'/api/imports/{bid}/files/a/01.mp3', headers=owner, content=b'ID3audio').status_code == 204
    assert client.put(f'/api/imports/{bid}/files/../evil.py', headers=owner, content=b'x').status_code in (404, 422)
    assert client.put(f'/api/imports/{bid}/files/a/x.exe', headers=owner, content=b'x').status_code == 422
    s = client.put(f'/api/imports/{bid}/book', headers=owner, json=BOOK).json()
    assert (s['units'], s['tracks'], s['cover'], s['title']) == (1, 1, 'p/0001.webp', BOOK['title'])
    assert client.patch(f'/api/imports/{bid}', headers=owner, json={'status': 'ready'}).json()['status'] == 'ready'

    # the owner sees it; files work with the bearer token and with the session cookie (for <img>/<audio>)
    assert [b['id'] for b in client.get('/api/imports', headers=owner).json()] == [bid]
    r = client.get(f'/api/imports/{bid}/files/p/0001.webp', headers=owner)
    assert r.status_code == 200 and r.headers['content-type'] == 'image/webp'
    assert client.post('/api/imports/session', headers=owner).status_code == 204
    assert client.get(f'/api/imports/{bid}/book.json').json()['mine'] is True
    client.delete('/api/imports/session')
    client.cookies.clear()

    # private: another user sees nothing
    assert client.get('/api/imports', headers=other).json() == []
    assert client.get(f'/api/imports/{bid}/book.json', headers=other).status_code == 404
    assert client.put(f'/api/imports/{bid}/book', headers=other, json=BOOK).status_code == 404


def test_teacher_shares_with_class(client, make_user):
    teacher = make_user('t-import@example.com')
    student = make_user('s-import@example.com')
    tid = client.get('/api/auth/me', headers=teacher).json()['id']
    client.patch(f'/api/admin/users/{tid}', headers=admin(client), json={'role': 'teacher'})
    code = client.post('/api/groups', headers=teacher, json={'name': 'Class'}).json()['invite_code']
    client.post('/api/groups/join', headers=student, json={'code': code})
    bid = client.post('/api/imports', headers=teacher, json={}).json()['id']
    client.put(f'/api/imports/{bid}/book', headers=teacher, json=BOOK)
    client.patch(f'/api/imports/{bid}', headers=teacher, json={'status': 'ready'})
    assert client.get('/api/imports', headers=student).json() == []
    client.patch(f'/api/imports/{bid}', headers=teacher, json={'share': 'class'})
    books = client.get('/api/imports', headers=student).json()
    assert [b['id'] for b in books] == [bid] and books[0]['mine'] is False
    assert client.get(f'/api/imports/{bid}/book.json', headers=student).status_code == 200
    assert client.delete(f'/api/imports/{bid}', headers=student).status_code == 403
    assert client.delete(f'/api/imports/{bid}', headers=teacher).status_code == 204
    assert client.get('/api/imports', headers=student).json() == []


def test_public_network_is_refused(client, make_user):
    h = make_user('lan@example.com')
    assert client.get('/api/imports', headers={**h, 'X-Forwarded-For': '192.168.1.20'}).status_code == 200
    assert client.get('/api/imports', headers={**h, 'X-Forwarded-For': '8.8.8.8'}).status_code == 403


def test_quota(client, make_user, monkeypatch):
    from app.config import get_settings
    h = make_user('quota@example.com')
    bid = client.post('/api/imports', headers=h, json={}).json()['id']
    monkeypatch.setattr(get_settings(), 'imports_quota_mb', 1)
    assert client.put(f'/api/imports/{bid}/files/a/big.mp3', headers=h, content=b'0' * (2 * 2**20)).status_code == 413
    assert not any(Path(get_settings().data_dir, 'books', bid, 'a').glob('*'))


def test_inbox_for_staff_only(client, make_user):
    from app.config import get_settings
    inbox = get_settings().inbox_dir
    (inbox / 'N3').mkdir(parents=True, exist_ok=True)
    (inbox / 'N3' / 'book.pdf').write_bytes(b'%PDF-1.4')
    (inbox / 'secret.txt').write_text('no')
    student = make_user('inbox-s@example.com')
    assert client.get('/api/imports/inbox/files', headers=student).status_code == 403
    files = client.get('/api/imports/inbox/files', headers=admin(client)).json()
    assert files == [{'name': 'N3/book.pdf', 'size': 8}]
    assert client.get('/api/imports/inbox/file', params={'name': 'N3/book.pdf'}, headers=admin(client)).content == b'%PDF-1.4'
    assert client.get('/api/imports/inbox/file', params={'name': '../../etc/passwd'}, headers=admin(client)).status_code == 404


def test_ai_request_shape(monkeypatch):
    """The Claude request carries the images and the digest, and the structured answer is returned as a dict."""
    anthropic = pytest.importorskip('anthropic')
    httpx = pytest.importorskip('httpx2')
    seen = {}
    answer = {'title': 'T', 'title_en': 'T', 'level': 'N3', 'category': 'grammar', 'unit_word': '課', 'answer_pages': [],
              'script_pages': [], 'groups': [], 'method': {'summary': 's', 'steps': ['a'], 'schedule': ''}, 'notes': ''}

    def handler(request: httpx.Request):
        seen['body'] = json.loads(request.content)
        seen['beta'] = request.headers.get('anthropic-beta', '')
        return httpx.Response(200, json={'id': 'msg_1', 'type': 'message', 'role': 'assistant', 'model': 'claude-opus-5-5',
                                         'content': [{'type': 'text', 'text': json.dumps(answer)}], 'stop_reason': 'end_turn',
                                         'stop_sequence': None, 'usage': {'input_tokens': 1, 'output_tokens': 1}})
    client = anthropic.Anthropic(api_key='test', http_client=httpx.Client(transport=httpx.MockTransport(handler)))
    out = ai.analyze('DIGEST', [{'page': 2, 'data': 'AAAA'}], 'ru', client=client)
    assert out['method']['steps'] == ['a']
    body = seen['body']
    assert body['model'] == 'claude-opus-5-5' and body['fallbacks'] == 'default' and 'server-side-fallback' in seen['beta']
    content = body['messages'][0]['content']
    assert content[0] == {'type': 'text', 'text': 'PDF page 2:'} and content[1]['type'] == 'image'
    assert 'DIGEST' in content[2]['text'] and 'Russian' in content[2]['text']
    assert body['output_config']['format']['type'] == 'json_schema'


def test_analyze_without_key(client, make_user, monkeypatch):
    monkeypatch.delenv('ANTHROPIC_API_KEY', raising=False)
    h = make_user('ai@example.com')
    assert client.post('/api/imports/analyze', headers=h, json={'digest': 'x'}).status_code == 501
