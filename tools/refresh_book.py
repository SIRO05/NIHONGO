"""Bring an imported book up to date: recognise its scanned pages, find its real lessons, make its cards, fix its
title / level / section — the same as the buttons on the book page, for one or many books, without a browser.

    backend/.venv/bin/python tools/refresh_book.py my-3ce2ecfd --cards
    backend/.venv/bin/python tools/refresh_book.py my-819c3e8d --lessons --cards --title "日本語総まとめ N2 漢字" --category vocab

--lessons  a scan imported before its text was known has equal chunks of pages as lessons: find the real ones
--cards    word / kanji books: make the cards from the text and the checked dictionary
Recognition (OCR) runs first if the book has no text yet (ocr.json, same as the server's app/ocr.py).
"""
import argparse
import json
import time
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'backend'))
from app import ocr  # noqa: E402
from app.config import get_settings  # noqa: E402
from app.db import SessionLocal  # noqa: E402
from app.models import ImportedBook  # noqa: E402

META = ('series', 'seriesTitle', 'title', 'titleEn', 'level', 'category', 'cefr', 'skills', 'publisher', 'free', 'unitWord')


def lines_of(d: Path):
    text = json.loads((d / 'text.json').read_text(encoding='utf-8')) if (d / 'text.json').is_file() else []
    if sum(1 for t in text if len(t) >= 20) >= max(1, len(text) * 0.3):  # the PDF had text
        return [[{'text': l, 'x': 0, 'y': i, 'w': 0, 'h': 0} for i, l in enumerate(t.split('\n')) if l] for t in text]
    if not (d / 'ocr.json').is_file():
        print('  recognising the pages (OCR)…', flush=True)
        ocr.start(d)  # the same background job as the site's, waited for here
        while (st := ocr.status(d))['running']:
            time.sleep(2)
        if st['error']:
            sys.exit(st['error'])
    pages = json.loads((d / 'ocr.json').read_text(encoding='utf-8'))['pages']
    return [[{'text': t, 'x': x, 'y': y, 'w': w, 'h': h} for x, y, w, h, t in p] for p in pages]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('book_id')
    ap.add_argument('--lessons', action='store_true')
    ap.add_argument('--cards', action='store_true')
    ap.add_argument('--title')
    ap.add_argument('--level', choices=['N5', 'N4', 'N3', 'N2', 'N1'])
    ap.add_argument('--category', choices=['grammar', 'reading', 'listening', 'vocab', 'exam'])
    args = ap.parse_args()
    d = get_settings().data_dir / 'books' / args.book_id
    book = json.loads((d / 'book.json').read_text(encoding='utf-8'))
    for k in ('title', 'level', 'category'):
        if getattr(args, k):
            book[k] = getattr(args, k)
    if args.lessons or args.cards:
        lines = lines_of(d)
        with tempfile.TemporaryDirectory() as tmp:
            bundle, inp, out = Path(tmp) / 'r.mjs', Path(tmp) / 'in.json', Path(tmp) / 'out.json'
            subprocess.run([str(ROOT / 'frontend/node_modules/.bin/esbuild'), str(ROOT / 'tools/importer/refresh.ts'), '--bundle',
                            '--platform=node', '--format=esm', '--define:import.meta.env={"BASE_URL":"/","DEV":false}', f'--outfile={bundle}', f'--alias:@={ROOT / "frontend/src"}', '--log-level=warning'], check=True)
            inp.write_text(json.dumps({'book': book, 'lines': lines, 'content': str(ROOT / 'frontend/public/content'),
                                       'lessons': args.lessons, 'cards': args.cards}, ensure_ascii=False), encoding='utf-8')
            subprocess.run(['node', str(bundle), str(inp), str(out)], check=True)
            res = json.loads(out.read_text(encoding='utf-8'))
        book = res['book']
        for line in res['log']:
            print('  ' + line, flush=True)
        if args.category:  # an explicit section wins over the card maker's "vocab"
            book['category'] = args.category
    (d / 'book.json').write_text(json.dumps(book, ensure_ascii=False), encoding='utf-8')
    units = [u for g in book['groups'] for u in g['units']]
    with SessionLocal() as db:
        b = db.get(ImportedBook, args.book_id)
        meta = json.loads(b.meta or '{}')
        meta.update({k: book.get(k) for k in META})
        meta.update(units=len(units), tracks=len({t['id'] for u in units for t in u.get('tracks') or []}))
        b.meta, b.title = json.dumps(meta, ensure_ascii=False), str(book.get('title') or b.title)[:200]
        b.size_bytes = sum(f.stat().st_size for f in d.rglob('*') if f.is_file())
        db.commit()
    print(f'done: {args.book_id} «{book.get("title")}» {book.get("level")} {book.get("category")}, {len(units)} lessons, '
          f'{sum(len(u.get("words") or []) for u in units)} cards')


if __name__ == '__main__':
    main()
