import os
import tempfile

import pytest

_tmp = tempfile.mkdtemp()
os.environ['NIHONGO_DATABASE_URL'] = f'sqlite:///{_tmp}/test.db'
os.environ['NIHONGO_SECRET_KEY'] = 'test-secret-key-long-enough-for-hs256-0123'
os.environ['NIHONGO_DATA_DIR'] = f'{_tmp}/data'
os.environ['NIHONGO_INBOX_DIR'] = f'{_tmp}/inbox'
os.environ['NIHONGO_ADMIN_EMAIL'] = 'admin@example.com'
os.environ['NIHONGO_ADMIN_PASSWORD'] = 'adminpass'

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


@pytest.fixture(scope='session')
def client():
    with TestClient(app) as c:
        yield c


def auth(client, email, password='secret123', name='User'):
    r = client.post('/api/auth/register', json={'email': email, 'name': name, 'password': password})
    if r.status_code == 409:
        r = client.post('/api/auth/login', json={'email': email, 'password': password})
    assert r.status_code in (200, 201), r.text
    return {'Authorization': f"Bearer {r.json()['token']}"}


@pytest.fixture
def make_user(client):
    return lambda email, **kw: auth(client, email, **kw)
