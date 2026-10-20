"""Optional text recognition (OCR) of a saved book's pages — for scanned PDFs, which have no text layer.

The import makes word and kanji cards from the text of the pages; a scan has none, so the server reads the page
images it already stores (<id>/p/0001.webp …) with RapidOCR (PaddleOCR models, Apache-2.0) and writes <id>/ocr.json:
one list per page of [x, y, w, h, text] lines (pixels of the page image). Runs offline, one book at a time, in a
background thread; the browser polls the progress. Needs requirements-ocr.txt (a computer; Termux cannot install it).
"""
import importlib.util
import json
import threading
import time
from pathlib import Path

_lock = threading.Lock()  # one book at a time: the model already uses all CPU cores
_jobs: dict[str, dict] = {}  # book id → {'done', 'total', 'error', 'running'}
_engine = None


def available() -> bool:
    return all(importlib.util.find_spec(m) is not None for m in ('rapidocr', 'onnxruntime', 'cv2'))


def status(book_dir: Path) -> dict:
    job = _jobs.get(book_dir.name)
    if job:
        return {k: job[k] for k in ('done', 'total', 'error', 'running')}
    pages = len(list((book_dir / 'p').glob('*.webp')))
    ready = (book_dir / 'ocr.json').is_file()
    return {'done': pages if ready else 0, 'total': pages, 'error': '', 'running': False}


def start(book_dir: Path) -> dict:
    """Start reading the book (no-op when it is already running or done)."""
    job = _jobs.get(book_dir.name)
    if (job and job['running']) or (book_dir / 'ocr.json').is_file():
        return status(book_dir)
    pages = sorted((book_dir / 'p').glob('*.webp'))
    _jobs[book_dir.name] = {'done': 0, 'total': len(pages), 'error': '', 'running': True}
    threading.Thread(target=_run, args=(book_dir, pages), daemon=True).start()
    return status(book_dir)


def _read(path: Path) -> list[list]:
    global _engine
    import cv2
    if _engine is None:
        from rapidocr import LangRec, RapidOCR
        _engine = RapidOCR(params={'Rec.lang_type': LangRec.JAPAN})
    img = cv2.imread(str(path))
    if img is None:
        return []
    r = _engine(img)
    if r.boxes is None:
        return []
    out = []
    for box, text, score in zip(r.boxes, r.txts, r.scores):
        if float(score) < 0.5 or not text.strip():
            continue
        xs, ys = [float(p[0]) for p in box], [float(p[1]) for p in box]
        out.append([round(min(xs)), round(min(ys)), round(max(xs) - min(xs)), round(max(ys) - min(ys)), text.strip()])
    return out


def _run(book_dir: Path, pages: list[Path]):
    job = _jobs[book_dir.name]
    try:
        with _lock:
            result = []
            for i, p in enumerate(pages):
                result.append(_read(p))
                job['done'] = i + 1
            tmp = book_dir / 'ocr.json.part'
            tmp.write_text(json.dumps({'version': 1, 'made': time.time(), 'pages': result}, ensure_ascii=False), encoding='utf-8')
            tmp.replace(book_dir / 'ocr.json')
    except Exception as e:  # noqa: BLE001 — reported to the user, the book itself is not touched
        job['error'] = f'{type(e).__name__}: {e}'
    finally:
        job['running'] = False
