"""In the portable copy (tools/make_portable.sh): every imported book becomes a built-in book of the shared library,
open to everyone, also guests — same id (my-…), so everyone's progress stays.

    python3 tools/portable_books.py ../nihongo-app_for_fleshcard

Moves DEST/backend/data/books/my-* into DEST/frontend/public/content/books/, adds them to its index.json, writes
DEST/frontend/src/lib/builtinBooks.ts (the site then loads them as static files) and removes them from the copy's
list of imported books (the database), so they are not listed twice. Run on the copy only — never on the site itself.
"""
import json
import shutil
import sqlite3
import sys
from pathlib import Path

KEYS = ['series', 'seriesTitle', 'title', 'titleEn', 'level', 'category', 'cefr', 'skills', 'publisher', 'free', 'unitWord',
        'units', 'tracks', 'cover']


def main():
    dest = Path(sys.argv[1]).resolve()
    if dest == Path(__file__).resolve().parent.parent:
        sys.exit('this is for the portable copy, not for the site itself')
    src, lib = dest / 'backend' / 'data' / 'books', dest / 'frontend' / 'public' / 'content' / 'books'
    idx = json.loads((lib / 'index.json').read_text(encoding='utf-8'))
    added = []
    for bj in sorted(src.glob('my-*/book.json')):
        book = json.loads(bj.read_text(encoding='utf-8'))
        units = [u for g in book['groups'] for u in g['units']]
        s = {k: book.get(k) for k in KEYS}
        s.update(id=bj.parent.name, series=book.get('series') or 'my', seriesTitle=book.get('seriesTitle') or '', titleEn=book.get('titleEn') or '',
                 publisher=book.get('publisher') or '', skills=book.get('skills') or [], free=False, units=len(units),
                 tracks=len({t['id'] for u in units for t in u.get('tracks') or []}),
                 cover='p/0001.webp' if (bj.parent / 'p' / '0001.webp').is_file() else None)
        if (lib / s['id']).exists():
            shutil.rmtree(lib / s['id'])
        shutil.move(str(bj.parent), str(lib / s['id']))
        added.append(s)
    new = {a['id'] for a in added}
    idx['books'] = added + [b for b in idx['books'] if b['id'] not in new]
    (lib / 'index.json').write_text(json.dumps(idx, ensure_ascii=False), encoding='utf-8')
    ids = sorted(b['id'] for b in idx['books'] if b['id'].startswith('my-'))
    db = sqlite3.connect(dest / 'backend' / 'nihongo.db')
    db.execute(f"delete from imported_books where id in ({','.join('?' * len(ids))})", ids) if ids else None
    db.commit()
    (dest / 'frontend' / 'src' / 'lib' / 'builtinBooks.ts').write_text(
        '/** Books imported on the main computer and built into this copy for everyone (also guests): served as static\n'
        ' *  files, ids kept so the progress stays. Written by tools/portable_books.py. */\n'
        f'export const BUILTIN_BOOKS = new Set<string>({json.dumps(ids)});\n', encoding='utf-8')
    print(f'{len(added)} books built in ({len(ids)} in all)')


if __name__ == '__main__':
    main()
