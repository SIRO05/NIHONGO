"""Make an imported JLPT test three parts, as the real exam: 言語知識（文字・語彙） / 言語知識（文法）・読解 / 聴解.
All the audio goes into 聴解 (in CD order, so the player plays it on like the exam does); pages that are not the test
(answers, explanations, extra practice) can be put into a «付録» part without audio.

    backend/.venv/bin/python tools/exam_parts.py my-bce46ebb 1-4 5-13 14-30 [--extra 31-40 "解答・練習"]

The three page ranges are the parts' pages in the imported book (look at the book's pages on the site, or at
book.json → pageCount). Ranges may touch the same page (a page with the end of 読解 and the start of 聴解).
"""
import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'backend'))
BOOKS = ROOT / 'backend' / 'data' / 'books'
PARTS = [('言語知識（文字・語彙）', ['grammar', 'reading']), ('言語知識（文法）・読解', ['grammar', 'reading']), ('聴解', ['listening'])]


def pages(s: str) -> list[int]:
    m = re.fullmatch(r'(\d+)-(\d+)', s)
    if not m:
        raise SystemExit(f'pages as 1-5, not {s!r}')
    return [int(m[1]), int(m[2])]


def natural(t):
    return [int(x) if x.isdigit() else x for x in re.split(r'(\d+)', t['id'])]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('book_id')
    ap.add_argument('ranges', nargs=3)
    ap.add_argument('--extra', nargs=2, metavar=('PAGES', 'TITLE'))
    args = ap.parse_args()
    path = BOOKS / args.book_id / 'book.json'
    book = json.loads(path.read_text(encoding='utf-8'))
    old = [u for g in book['groups'] for u in g['units']]
    tracks = sorted({t['id']: t for u in old for t in u.get('tracks') or []}.values(), key=natural)
    for t in tracks:
        t['lesson'] = 3
    units = [{'id': f'U0{i}', 'label': label, 'title': label, 'pages': pages(r), 'skills': skills}
             for i, ((label, skills), r) in enumerate(zip(PARTS, args.ranges), 1)]
    units[2]['tracks'] = tracks
    title = next((g.get('title') for g in book['groups'] if g.get('title') and not g['title'].startswith('🎧')
                  and g['title'] not in ('付録', 'はじめに') and not re.search(r'[^\x00-ɏ　-鿿＀-￯ ]', g['title'])), book['title'])
    book['groups'] = [{'title': title, 'units': units}]
    if args.extra:
        book['groups'].append({'title': '付録', 'units': [{'id': 'KEY', 'label': args.extra[1], 'title': args.extra[1],
                                                         'pages': pages(args.extra[0]), 'skills': []}]})
    book['unitWord'] = ''
    path.write_text(json.dumps(book, ensure_ascii=False), encoding='utf-8')

    from app.db import SessionLocal
    from app.models import ImportedBook
    with SessionLocal() as db:
        b = db.get(ImportedBook, args.book_id)
        meta = json.loads(b.meta or '{}')
        meta.update(unitWord='', units=3, tracks=len(tracks))
        b.meta = json.dumps(meta, ensure_ascii=False)
        db.commit()
    for g in book['groups']:
        for u in g['units']:
            print(f"  {u['label']:16} p.{u['pages'][0]}–{u['pages'][1]}  {len(u.get('tracks') or [])} audio")


if __name__ == '__main__':
    main()
