"""«🤖 Проверить аудио» of an imported book: what each track is (tools/classify_tracks.py) and whether every word and
example sounds as written (tools/verify_audio.py --fix); for a JLPT test (category exam) also whether every question
track begins with its «M番» (tools/check_jlpt_cuts.py --fix) and its test with the book's own numbering and answers
(tools/build_tests.py --save). Run in the background with the speech recognition of .work/venv (faster-whisper;
optional — the button says when it is not installed)."""
import json
import subprocess
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
PY = ROOT / '.work' / 'venv' / 'bin' / 'python'
_jobs: dict[str, dict] = {}


def available() -> bool:
    return PY.is_file()


def status(book_id: str) -> dict:
    return _jobs.get(book_id, {'state': 'idle'})


def start(book_id: str) -> dict:
    if _jobs.get(book_id, {}).get('state') == 'running':
        return _jobs[book_id]
    _jobs[book_id] = {'state': 'running', 'step': 'classify'}

    def run():
        try:
            steps = [('classify', ['tools/classify_tracks.py', book_id, '--save']),
                     ('verify', ['tools/verify_audio.py', '--book', book_id, '--fix'])]
            meta = ROOT / 'backend' / 'data' / 'books' / book_id / 'book.json'
            if meta.is_file() and json.loads(meta.read_text(encoding='utf-8')).get('category') == 'exam':
                steps += [('cuts', ['tools/check_jlpt_cuts.py', book_id, '--fix']),
                          ('tests', ['tools/build_tests.py', book_id, '--save'])]
            for step, cmd in steps:
                _jobs[book_id]['step'] = step
                r = subprocess.run([str(PY), '-I', *cmd], cwd=ROOT, capture_output=True, text=True)
                if r.returncode:
                    raise RuntimeError(r.stderr[-500:])
                _jobs[book_id]['log'] = r.stdout.strip().splitlines()[-1:]  # the summary line
            _jobs[book_id]['state'] = 'done'
        except Exception as e:  # noqa: BLE001 — shown to the owner
            _jobs[book_id].update(state='error', error=str(e))

    threading.Thread(target=run, daemon=True).start()
    return _jobs[book_id]
