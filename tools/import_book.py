"""Import a textbook from a folder on this computer — the same result as the import wizard on the site, without a browser.

    backend/.venv/bin/python tools/import_book.py "../books/inbox/new approach/N2" --owner you@mail.com
    backend/.venv/bin/python tools/import_book.py FOLDER --owner you@mail.com --title "…" --level N3 --category exam --share class

The folder holds the book's PDF (one or several parts, taken in name order), its audio (mp3/m4a/wav/ogg/wma, any
sub-folder; wma is converted) and, for a word book, a .words.tsv word list. What happens, as in the wizard:
pages are rendered (webp, 1100 px), their text is read — or recognised (OCR) when the PDF is a scan —, the audio is
split into phrases, and the site's own analyzer (frontend/src/modules/importer, run with node) finds the lessons,
places the audio, applies the word list and makes word / kanji cards. The book is saved for --owner (private, or
--share class), exactly like a book imported on the site. Needs: backend/.venv with requirements-ocr.txt + pymupdf,
node + frontend/node_modules, ffmpeg. The site may keep running.
"""
import argparse
import hashlib
import json
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import pymupdf
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'backend'))
from app.config import get_settings  # noqa: E402
from app.db import SessionLocal  # noqa: E402
from app.models import ImportedBook, User  # noqa: E402

PAGE_WIDTH = 1100  # as the wizard (ImportPage.tsx)
AUDIO = {'.mp3', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.wav', '.flac', '.webm'}
CONVERT = {'.wma'}  # browsers cannot play these: converted to mp3
META = ('series', 'seriesTitle', 'title', 'titleEn', 'level', 'category', 'cefr', 'skills', 'publisher', 'free', 'unitWord')


def natural(p: Path):
    return [int(x) if x.isdigit() else x.lower() for x in re.split(r'(\d+)', str(p))]


def track_id(name: str, index: int) -> str:
    """Same rule as trackId() in frontend/src/modules/importer/audio.ts."""
    cd = re.fullmatch(r'(?i)CD\s*(\d{1,2})\D+(\d{1,3})', Path(name).stem.strip())
    if cd:  # the first number is the disc, not the lesson
        return f'CD{cd[1]}-{cd[2].zfill(3)}'
    base = re.sub(r'(^|[^A-Za-z])[NＮ][1-5](?![0-9])', r'\1', Path(name).stem)
    nums = re.findall(r'\d+', base)
    if len(nums) >= 2 and len(nums[0]) <= 3 and len(nums[1]) <= 3:
        return f'{nums[0].zfill(2)}-{nums[1].zfill(2)}'
    if nums and len(nums[0]) <= 4:
        return nums[0].zfill(2)
    return str(index + 1).zfill(2)


def phrases(path: Path):
    """Duration and speech phrases between pauses — same rule as analyzeAudio() in audio.ts (-38 dB, 0.35 s)."""
    for attempt in range(3):  # ffmpeg can fail when the computer is very busy: try again
        r = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-f', 's16le', '-ac', '1', '-ar', '8000', '-'], capture_output=True)
        if r.returncode == 0 and r.stdout:
            break
    else:
        raise RuntimeError(f'cannot decode {path.name}: {r.stderr.decode(errors="replace")[:200]}')
    raw = r.stdout
    data = np.frombuffer(raw, np.int16).astype(np.float32) / 32768
    win, thr, total = 160, 10 ** (-38 / 20), len(data) / 8000
    n = len(data) // win
    loud = np.sqrt(np.mean(data[:n * win].reshape(-1, win) ** 2, axis=1)) > thr
    segs, silent_since, start = [], 0.0, None
    for i, v in enumerate(loud):
        t = i * 0.02
        if v:
            start = t if start is None else start
            silent_since = None
        else:
            silent_since = t if silent_since is None else silent_since
            if start is not None and t - silent_since >= 0.35:
                if silent_since - start > 0.25:
                    segs.append([round(max(0, start - 0.08), 2), round(silent_since + 0.12, 2)])
                start = None
    if start is not None and total - start > 0.25:
        segs.append([round(max(0, start - 0.08), 2), round(total, 2)])
    return round(total, 2), segs


def listening_scripts(audio):
    """Listening cut by tools/jlpt_listening.py: the recognised text of each question becomes its script."""
    out = {}
    for folder in {f.parent for f in audio}:
        cuts, asr = folder / 'cuts.txt', folder / 'asr.json'
        if not (cuts.is_file() and asr.is_file()):
            continue
        segs = json.loads(asr.read_text(encoding='utf-8'))
        for line in cuts.read_text(encoding='utf-8').splitlines():
            name, span = line.split('\t')[:2]
            a, b = (float(x) for x in span.split('-'))
            text = '\n'.join(sg['text'].strip() for sg in segs if a - 0.5 <= sg['start'] < b - 0.3 and sg['text'].strip())
            if text:
                out[name] = '🤖 распознано автоматически (возможны ошибки)\n' + text
    return out


def text_lines(page):
    """Lines of a PDF page like pageText() in pdf.ts: text, size of the biggest letters, position."""
    rows = []
    for block in page.get_text('dict')['blocks']:
        for line in block.get('lines', []):
            for span in line['spans']:
                s = span['text']
                if not s.strip():
                    continue
                y, size, x = span['bbox'][1], span['size'], span['bbox'][0]
                row = next((r for r in rows if abs(r['y'] - y) < max(2, size * 0.45)), None)
                if row:
                    row['parts'].append((x, s))
                    row['size'] = max(row['size'], size)
                else:
                    rows.append({'y': y, 'size': size, 'parts': [(x, s)]})
    rows.sort(key=lambda r: r['y'])
    return [{'text': re.sub(r'\s+', ' ', ''.join(s for _, s in sorted(r['parts']))).strip(), 'size': round(r['size'], 1), 'y': r['y']}
            for r in rows if ''.join(s for _, s in r['parts']).strip()]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('folder')
    ap.add_argument('--owner', required=True, help='e-mail of the account the book belongs to')
    ap.add_argument('--title')
    ap.add_argument('--level', choices=['N5', 'N4', 'N3', 'N2', 'N1'])
    ap.add_argument('--category', choices=['grammar', 'reading', 'listening', 'vocab', 'exam'])
    ap.add_argument('--share', choices=['private', 'class'], default='private')
    args = ap.parse_args()
    folder = Path(args.folder)
    pdfs = sorted(folder.rglob('*.pdf'), key=natural)
    audio = sorted([p for p in folder.rglob('*') if p.suffix.lower() in AUDIO | CONVERT], key=natural)
    tsv = next(iter(sorted(folder.rglob('*.words.tsv'))), None)
    if not pdfs:
        sys.exit(f'no PDF in {folder}')
    with SessionLocal() as db:
        owner = db.query(User).filter_by(email=args.owner.lower()).one_or_none()
        if not owner:
            sys.exit(f'no account {args.owner}')
        owner_id = owner.id
    book_id = f'my-{secrets.token_hex(4)}'
    out = get_settings().data_dir / 'books' / book_id
    (out / 'p').mkdir(parents=True)
    print(f'{book_id}: {len(pdfs)} PDF, {len(audio)} audio, word list: {tsv.name if tsv else "-"}', flush=True)
    try:
        build(folder, pdfs, audio, tsv, out, book_id, owner_id, args)
    except BaseException:
        shutil.rmtree(out, ignore_errors=True)  # nothing half-imported is left behind
        raise


def build(folder, pdfs, audio, tsv, out, book_id, owner_id, args):
    # 1. pages: image + text
    pages, outline, n, ratio, title = [], [], 0, 1.414, None
    for f in pdfs:
        doc = pymupdf.open(f)
        title = title or (doc.metadata or {}).get('title') or None
        for lvl, t, pg in doc.get_toc():
            outline.append({'title': t.strip(), 'page': pg + n, 'depth': lvl - 1})
        for page in doc:
            n += 1
            zoom = PAGE_WIDTH / page.rect.width
            pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
            img = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
            img.save(out / 'p' / f'{n:04d}.webp', 'WEBP', quality=62)
            if n == 3 or (n == 1 and doc.page_count < 3):
                ratio = pix.height / pix.width
            lines = text_lines(page)
            pages.append({'n': n, 'lines': lines, 'img': np.asarray(img)})
            if n % 20 == 0:
                print(f'  pages {n}', flush=True)
    for p in pages:
        sizes = sorted(l['size'] for l in p['lines'])
        p['body'] = sizes[len(sizes) // 2] if sizes else 0
        p['chars'] = sum(len(l['text']) for l in p['lines'])
    # a scan — or a PDF whose text layer is garbage (a bad OCR made earlier: 「H*ffiHtffiA?」): almost no Japanese in it
    jp = sum(len(re.findall(r'[ぁ-ゟァ-ヿ一-鿿]', l['text'])) for p in pages for l in p['lines'])
    scanned = sum(1 for p in pages if p['chars'] >= 20) < len(pages) * 0.5 or jp < sum(p['chars'] for p in pages) * 0.15
    ocr = []
    if scanned and not tsv:  # 2. a scan: recognise the text (same model and format as the server's OCR, app/ocr.py);
        # a word list gives the lessons and the words by itself
        from rapidocr import LangRec, RapidOCR
        eng = None
        # recognised once per PDF: a second import of the same file takes the text from the cache
        key = hashlib.sha1(b''.join(hashlib.sha1(f.read_bytes()).digest() for f in pdfs)).hexdigest()[:20]
        cache = ROOT / '.work' / 'ocr-cache' / f'{key}.json'
        cached = json.loads(cache.read_text(encoding='utf-8')) if cache.is_file() else None
        for p in pages:
            if cached:
                lines = cached[p['n'] - 1]
            else:
                eng = eng or RapidOCR(params={'Rec.lang_type': LangRec.JAPAN})
                r = eng(p['img'][:, :, ::-1])
                lines = []
                if r.boxes is not None:
                    for box, text, score in zip(r.boxes, r.txts, r.scores):
                        if float(score) >= 0.5 and text.strip():
                            xs, ys = [float(q[0]) for q in box], [float(q[1]) for q in box]
                            lines.append([round(min(xs)), round(min(ys)), round(max(xs) - min(xs)), round(max(ys) - min(ys)), text.strip()])
            ocr.append(lines)
            ls = sorted(lines, key=lambda l: (l[1], l[0]))
            p['lines'] = [{'text': l[4], 'size': l[3], 'y': l[1]} for l in ls]
            hs = sorted(l[3] for l in ls)
            p['body'], p['chars'] = (hs[len(hs) // 2] if hs else 0), sum(len(l[4]) for l in ls)
            if p['n'] % 20 == 0:
                print(f'  OCR {p["n"]}/{len(pages)}', flush=True)
        (out / 'ocr.json').write_text(json.dumps({'version': 1, 'pages': ocr}, ensure_ascii=False), encoding='utf-8')
        if not cached:
            cache.parent.mkdir(parents=True, exist_ok=True)
            cache.write_text(json.dumps(ocr, ensure_ascii=False), encoding='utf-8')
    # text.json: the PDF's own text (the server's OCR text is in ocr.json)
    (out / 'text.json').write_text(json.dumps(['' if ocr else '\n'.join(l['text'] for l in p['lines']) for p in pages],
                                              ensure_ascii=False), encoding='utf-8')

    # 3. audio: ids as the wizard, phrases, files (wma → mp3)
    (out / 'a').mkdir()
    ids, seen, tracks = [], {}, []
    for i, f in enumerate(audio):
        tid = track_id(f.name, i)
        k = seen.get(tid, 0)
        seen[tid] = k + 1
        if k:
            tid = f'{tid}_{k + 1}'
        ext = '.mp3' if f.suffix.lower() in CONVERT else f.suffix.lower()
        dst = out / 'a' / f'{tid}{ext}'
        if f.suffix.lower() in CONVERT:
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(f), '-vn', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '96k', str(dst)], check=True)
        else:
            shutil.copy2(f, dst)
        dur, segs = phrases(dst)
        tracks.append({'id': tid, 'name': f.name, 'duration': dur, 'segments': segs, 'file': f'a/{dst.name}'})
    print(f'  audio {len(tracks)}', flush=True)

    # 4. the site's analyzer (node), word list, cards
    source = {'fileName': pdfs[0].name, 'pageCount': len(pages), 'pageRatio': ratio, 'outline': outline,
              'title': title if title and not re.match(r'(?i)^untitled|microsoft|\.(docx?|indd)$', title) else folder.name,
              'pages': [{'n': p['n'], 'lines': p['lines'], 'body': p['body'], 'chars': p['chars']} for p in pages],
              'audio': tracks, 'ocr': bool(ocr)}
    lines = ([[{'text': l[4], 'x': l[0], 'y': l[1], 'w': l[2], 'h': l[3]} for l in pg] for pg in ocr] if ocr
             else [[{'text': l['text'], 'x': 0, 'y': l['y'], 'w': 0, 'h': l['size']} for l in p['lines']] for p in pages])
    with tempfile.TemporaryDirectory() as tmp:
        bundle = Path(tmp) / 'entry.mjs'
        subprocess.run([str(ROOT / 'frontend/node_modules/.bin/esbuild'), str(ROOT / 'tools/importer/entry.ts'), '--bundle',
                        '--platform=node', '--format=esm', '--define:import.meta.env={"BASE_URL":"/","DEV":false}', f'--outfile={bundle}', f'--alias:@={ROOT / "frontend/src"}', '--log-level=warning'], check=True)
        inp, res = Path(tmp) / 'in.json', Path(tmp) / 'out.json'
        inp.write_text(json.dumps({'source': source, 'words': tsv.read_text(encoding='utf-8') if tsv else None, 'lines': lines,
                                   'content': str(ROOT / 'frontend/public/content'), 'title': args.title, 'level': args.level,
                                   'category': args.category}, ensure_ascii=False), encoding='utf-8')
        subprocess.run(['node', str(bundle), str(inp), str(res)], check=True)
        result = json.loads(res.read_text(encoding='utf-8'))
    book = result['book']
    book.update(id=book_id, source='import', pageCount=len(pages), pageRatio=round(ratio, 4))
    scripts = listening_scripts(audio)
    for u in (u for g in book['groups'] for u in g['units']):
        for t in u.get('tracks') or []:
            if not t.get('script') and t.get('tag') in scripts:
                t['script'] = scripts[t['tag']]
    for line in result['log']:
        print('  ' + line, flush=True)
    (out / 'book.json').write_text(json.dumps(book, ensure_ascii=False), encoding='utf-8')

    # 5. the library entry, as PUT /imports/{id}/book does
    units = [u for g in book['groups'] for u in g['units']]
    meta = {k: book.get(k) for k in META}
    meta.update(units=len(units), tracks=len({t['id'] for u in units for t in u.get('tracks') or []}), cover='p/0001.webp')
    size = sum(f.stat().st_size for f in out.rglob('*') if f.is_file())
    with SessionLocal() as db:
        db.add(ImportedBook(id=book_id, owner_id=owner_id, title=str(book.get('title') or '')[:200], share=args.share,
                            status='ready', meta=json.dumps(meta, ensure_ascii=False), size_bytes=size))
        db.commit()
    print(f'done: {book_id} «{book.get("title")}» {book.get("level")} {book.get("category")}, {len(units)} lessons, '
          f'{meta["tracks"]} tracks, {size / 2**20:.0f} MB', flush=True)
    # what each track is (text / 聴解 task / dialogue…), heard by speech recognition — when it is installed (.work/venv)
    asr_python = ROOT / '.work' / 'venv' / 'bin' / 'python'
    if asr_python.is_file():
        if meta['tracks']:
            subprocess.run([str(asr_python), '-I', str(ROOT / 'tools' / 'classify_tracks.py'), book_id, '--save'])
        # and every word / example of it is heard and compared with its text (repaired when it does not match)
        if any(u.get('words') for u in units):
            subprocess.run([str(asr_python), '-I', str(ROOT / 'tools' / 'verify_audio.py'), '--book', book_id, '--fix'])


if __name__ == '__main__':
    main()
