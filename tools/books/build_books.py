"""Build the textbook library (grammar / reading / listening) for the site.

Reads the curated configs in content-src/books/*.json and the user's own copies of the books in ../books/,
and writes everything to frontend/public/content/books/ (git-ignored, the books are copyrighted):

    books/index.json            list of textbooks (for the library page)
    books/<id>/book.json        structure of one book: groups → units, audio tracks, scripts, answer keys
    books/<id>/p/0001.webp      page images
    books/<id>/a/<track>.mp3    audio tracks (re-encoded, mono)

    python3 tools/books/build_books.py [--only irodori-starter] [--books-dir ../books]

Copyright: only books marked "free": true (いろどり, official JLPT samples — free for study) go into the shared
library everyone sees. Paid textbooks are imported by each user from their own copy (the site's "Import a textbook"
page, stored in backend/data, local network only). --all also builds/lists paid configs (private use only);
--prune deletes already built folders of books that are not in the shared library any more.
"""
import argparse
import json
import re
import shutil
import statistics
import subprocess
import zipfile
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path

try:  # not needed for --index-only / --prune
    import pymupdf
    from PIL import Image
except ImportError:
    pymupdf = Image = None

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'content-src' / 'books'
OUT = ROOT / 'frontend' / 'public' / 'content' / 'books'
PAGE_WIDTH = 1100
JP = re.compile(r'[぀-ヿ一-鿿]')
TRACK_KIND = {'kiku': 'listening', 'kaiwa': 'dialogue', 'katachi': 'grammar', 'hanasu': 'speaking', 'yomu': 'reading',
              'kyoshitsu': 'classroom', 'kanji': 'kanji', 'oto': 'sounds', 'shadowing': 'shadowing'}


# ---------------------------------------------------------------- pages
def _render(args):
    pdf, first, last, outdir = args
    doc = pymupdf.open(pdf)
    for i in range(first, last + 1):
        dst = Path(outdir) / f'{i:04d}.webp'
        if dst.exists():
            continue
        page = doc[i - 1]
        zoom = PAGE_WIDTH / page.rect.width
        pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
        Image.frombytes('RGB', (pix.width, pix.height), pix.samples).save(dst, 'WEBP', quality=62, method=4)
    return last - first + 1


def render_pages(pdf: Path, outdir: Path, jobs: int) -> tuple[int, float]:
    outdir.mkdir(parents=True, exist_ok=True)
    doc = pymupdf.open(pdf)
    n = doc.page_count
    ratio = doc[min(5, n - 1)].rect.height / doc[min(5, n - 1)].rect.width
    chunk = max(1, n // (jobs * 4))
    tasks = [(str(pdf), a, min(n, a + chunk - 1), str(outdir)) for a in range(1, n + 1, chunk)]
    with ProcessPoolExecutor(jobs) as ex:
        list(ex.map(_render, tasks))
    return n, round(ratio, 4)


# ---------------------------------------------------------------- audio
def speech_segments(path: Path) -> list[list[float]]:
    """Phrase boundaries by silence detection — used for shadowing / phrase-by-phrase repeat."""
    out = subprocess.run(['ffmpeg', '-hide_banner', '-i', str(path), '-af', 'silencedetect=noise=-38dB:d=0.35', '-f', 'null', '-'],
                         capture_output=True, text=True).stderr
    starts = [float(x) for x in re.findall(r'silence_start: ([\d.]+)', out)]
    ends = [float(x) for x in re.findall(r'silence_end: ([\d.]+)', out)]
    dur = re.search(r'Duration: (\d+):(\d+):([\d.]+)', out)
    total = int(dur[1]) * 3600 + int(dur[2]) * 60 + float(dur[3]) if dur else 0
    segs, last = [], 0.0
    for s, e in zip(starts, ends + [total] * (len(starts) - len(ends))):
        if s - last > 0.25:
            segs.append([round(max(0, last - 0.08), 2), round(s + 0.12, 2)])
        last = e
    if total - last > 0.25:
        segs.append([round(max(0, last - 0.08), 2), round(total, 2)])
    return segs


def transcode(src: Path, dst: Path):
    if not dst.exists() or dst.stat().st_mtime < src.stat().st_mtime:  # new, or its source was made again
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(src), '-map', '0:a', '-ac', '1', '-ar', '24000',
                        '-c:a', 'libmp3lame', '-b:a', '56k', str(dst)], check=True)
    return speech_segments(dst)


def build_audio(book: dict, books_dir: Path, outdir: Path, jobs: int) -> dict:
    """Returns {track_id: {...}}; track ids look like "01-02" (lesson-number)."""
    cfg = book.get('audio')
    if not cfg:
        return {}
    adir = outdir / 'a'
    adir.mkdir(parents=True, exist_ok=True)
    tmp = outdir.parent / '_tmp' / book['id']
    tmp.mkdir(parents=True, exist_ok=True)
    pat = re.compile(cfg.get('pattern', '(.+)'))
    files = []
    if 'zip' in cfg:
        with zipfile.ZipFile(books_dir / cfg['zip']) as z:
            for name in z.namelist():
                m = pat.search(Path(name).name)
                if m:
                    src = tmp / Path(name).name
                    if not src.exists() and not (adir / f'{m[1]}-{m[2]}.mp3').exists():
                        src.write_bytes(z.read(name))
                    files.append((m, src))
    elif 'dir' in cfg:
        for f in sorted((books_dir / cfg['dir']).glob('*.mp3')):
            m = pat.search(f.name)
            if m:
                files.append((m, f))
    else:  # explicit list: {"files": [{"id": "L", "path": "...mp3", "kind": "listening"}]}
        for spec in cfg['files']:
            files.append((re.match(r'(?P<id>.+)', spec['id']), books_dir / spec['path'], spec))
    tracks = {}

    def one(item):
        if len(item) == 3:  # explicit file
            _, src, spec = item
            tid = spec['id']
            segs = transcode(src, adir / f'{tid}.mp3')
            return tid, {'id': tid, 'file': f'a/{tid}.mp3', 'kind': spec.get('kind', 'listening'), 'tag': spec.get('tag', ''),
                         'lesson': spec.get('lesson', 0), 'duration': segs[-1][1] if segs else 0, 'segments': segs}
        m, src = item
        tid = f'{int(m[1]):02d}-{int(m[2]):02d}' if m.re.groups >= 2 else m[1]
        kind_raw = m[3] if m.re.groups >= 3 else ''
        kind = next((v for k, v in TRACK_KIND.items() if kind_raw.startswith(k)), cfg.get('defaultKind', 'listening'))
        segs = transcode(src, adir / f'{tid}.mp3')
        return tid, {'id': tid, 'file': f'a/{tid}.mp3', 'kind': kind, 'tag': kind_raw, 'lesson': int(m[1]),
                     'duration': segs[-1][1] if segs else 0, 'segments': segs}

    with ThreadPoolExecutor(jobs) as ex:
        for tid, t in ex.map(one, files):
            tracks[tid] = t
    for item in files:
        src = item[1]
        if src.parent == tmp and src.exists():
            src.unlink()
    return dict(sorted(tracks.items()))


# ---------------------------------------------------------------- irodori: track → page anchors and scripts
def page_lines(page) -> list[str]:
    """Visual text lines without furigana. Ruby is set in a much smaller font; spans on the same baseline
    (PyMuPDF splits them around ruby) are merged back into one line. Two-column pages are read column by column."""
    d = page.get_text('dict')
    spans = [s for b in d['blocks'] for l in b.get('lines', []) for s in l['spans'] if s['text'].strip()]
    if not spans:
        return []
    body = statistics.median(s['size'] for s in spans)
    mid = page.rect.width / 2
    rows: list[list] = []  # [baseline y, spans, right edge]
    for s in sorted((s for s in spans if s['size'] >= body * 0.72), key=lambda s: (s['bbox'][3], s['bbox'][0])):
        y = s['bbox'][3]
        for r in rows:
            if abs(r[0] - y) < body * 0.45 and -2 <= s['bbox'][0] - r[2] < body * 2.5:
                r[1].append(s); r[2] = s['bbox'][2]
                break
        else:
            rows.append([y, [s], s['bbox'][2]])
    def key(r):
        x0 = r[1][0]['bbox'][0]
        return (1 if x0 >= mid - 5 else 0, r[0], x0)
    return [re.sub(r'\s+', ' ', ''.join(x['text'] for x in r[1])).strip() for r in sorted(rows, key=key)]


TRACK_RE = re.compile(r'^(\d{2})-(\d{2})$')
SKIP = ('第', '©', '入門', '初級', '初中級', 'スクリプト')


def irodori_anchors_and_scripts(pdf: Path, book: dict) -> tuple[dict, dict]:
    """Track id → first page where it appears (the task), and → script text (a later occurrence followed by dialogue)."""
    doc = pymupdf.open(pdf)
    anchors, scripts = {}, {}
    for g in book['groups']:
        for u in g['units']:
            if 'audioLesson' not in u:
                continue
            a, b = u['pages']
            for p in range(a, b + 1):
                lines = page_lines(doc[p - 1])
                i = 0
                while i < len(lines):
                    m = TRACK_RE.match(lines[i].replace('\u3000', '').strip())
                    if not m:
                        i += 1
                        continue
                    tid = f'{m[1]}-{m[2]}'
                    if int(m[1]) != u['audioLesson']:
                        i += 1
                        continue
                    first = tid not in anchors
                    anchors.setdefault(tid, p)
                    body, i = [], i + 1
                    while i < len(lines) and not TRACK_RE.match(lines[i].replace('\u3000', '').strip()):
                        line = lines[i]
                        if re.match(r'^[①-⑳]$', line):
                            i += 1
                            continue
                        if body and re.match(r'^\d+\s*[.．]', line):  # next numbered task starts
                            break
                        if JP.search(line) and not line.startswith(SKIP) and len(JP.findall(line)) >= len(re.findall(r'[A-Za-z]', line)):
                            body.append(line)
                        i += 1
                    body = [l for l in body if 'ましょう' not in l and not re.search(r'[／/]\s*[／/]', l)]
                    cut = next((k for k, l in enumerate(body) if re.match(r'^([a-hａ-ｈ]\s*[.．]|を|[(（]?\d)', l)), None)
                    if cut is not None:  # answer options / next task follow the transcript
                        body = body[:cut]
                    speaker = re.compile(r'^[^\s：:、。]{1,10}\s?[：:]')
                    dialogue = sum(1 for l in body if speaker.match(l))
                    if body and dialogue:  # only real transcripts (lines with speakers), never task instructions
                        scripts[tid] = '\n'.join(body)
    return anchors, scripts


# ---------------------------------------------------------------- main
def combined_pdf(book: dict, books_dir: Path, outdir: Path) -> Path | None:
    """A book may be made of several PDFs (e.g. JLPT: questions + transcript + answer key) — join them in order."""
    if book.get('pdf'):
        return books_dir / book['pdf']
    if not book.get('pdfs'):
        return None
    tmp = outdir.parent / '_tmp' / f"{book['id']}.pdf"
    tmp.parent.mkdir(parents=True, exist_ok=True)
    if not tmp.exists():
        doc = pymupdf.open()
        for f in book['pdfs']:
            doc.insert_pdf(pymupdf.open(books_dir / f))
        doc.save(tmp)
    return tmp


def pages_text(pdf: Path, a: int, b: int) -> str:
    doc = pymupdf.open(pdf)
    lines = []
    for p in range(a, b + 1):
        lines += [l for l in page_lines(doc[p - 1]) if JP.search(l) and not re.match(r'^(Ｎ\d|N\d|\d+$)', l) and 'スクリプト' not in l]
    return '\n'.join(lines)


# book fields copied into the library index (index.json)
META = ('id', 'series', 'seriesTitle', 'title', 'titleEn', 'level', 'category', 'cefr', 'skills', 'publisher', 'free', 'unitWord')


def build_book(book: dict, books_dir: Path, jobs: int) -> dict:
    outdir = OUT / book['id']
    outdir.mkdir(parents=True, exist_ok=True)
    pdf = combined_pdf(book, books_dir, outdir)
    info = {k: v for k, v in book.items() if k not in ('pdf', 'pdfs', 'audio')}
    if pdf:
        n, ratio = render_pages(pdf, outdir / 'p', jobs)
        info['pageCount'], info['pageRatio'] = n, ratio
    tracks = build_audio(book, books_dir, outdir, jobs)
    if book.get('series') == 'irodori' and pdf:
        anchors, scripts = irodori_anchors_and_scripts(pdf, book)
        for tid, t in tracks.items():
            t['page'] = anchors.get(tid)
            if tid in scripts:
                t['script'] = scripts[tid]
    for g in info['groups']:
        for u in g['units']:
            if 'audioLesson' in u:
                u['tracks'] = [t for t in tracks.values() if t['lesson'] == u['audioLesson']]
            elif 'tracks' in u:
                u['tracks'] = [dict(tracks[t]) for t in u['tracks'] if t in tracks]
                for tr in u['tracks']:
                    sp = u.get('scriptPages', {}).get(tr['id'])
                    if u.get('scriptText', {}).get(tr['id']):  # e.g. OCR of a scanned transcript
                        tr['script'] = u['scriptText'][tr['id']]
                    elif sp and pdf:
                        text = pages_text(pdf, sp[0], sp[1])
                        if text:
                            tr['script'] = text
                    if sp and not tr.get('script'):  # scanned transcript: show the book page instead
                        tr['scriptPage'] = sp[0]
                    if u.get('trackPage'):
                        tr['page'] = u['trackPage']
                    tr.update(u.get('trackInfo', {}).get(tr['id'], {}))  # label, kind, synthetic (tools/jlpt_samples.py)
            u.pop('scriptPages', None)
            u.pop('trackInfo', None)
            u.pop('scriptText', None)
            u.pop('trackPage', None)
    json.dump(info, open(outdir / 'book.json', 'w', encoding='utf-8'), ensure_ascii=False)
    summary = {k: info.get(k) for k in META}
    summary['units'] = sum(len(g['units']) for g in info['groups'])
    summary['tracks'] = len(tracks)
    summary['cover'] = 'p/0001.webp' if pdf else None
    return summary


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--books-dir', default=str(ROOT.parent / 'books'))
    ap.add_argument('--only', nargs='*')
    ap.add_argument('--jobs', type=int, default=8)
    ap.add_argument('--all', action='store_true', help='also paid books (private use only — never publish them)')
    ap.add_argument('--index-only', action='store_true', help='only rewrite index.json')
    ap.add_argument('--prune', action='store_true', help='delete built folders of books not in the shared library')
    args = ap.parse_args()
    if not args.index_only and not args.prune and pymupdf is None:
        raise SystemExit('pip install pymupdf pillow')
    OUT.mkdir(parents=True, exist_ok=True)
    configs = []
    for f in sorted(SRC.glob('*.json')):
        data = json.load(open(f, encoding='utf-8'))
        configs.extend(data if isinstance(data, list) else [data])
    skipped = [b['id'] for b in configs if not b.get('free') and not args.all]
    if skipped:
        print('not in the shared library (not free; import them on the site instead):', ', '.join(skipped))
    configs = [b for b in configs if b.get('free') or args.all]
    index_path = OUT / 'index.json'
    index = {b['id']: b for b in json.load(open(index_path))['books']} if index_path.exists() else {}
    for book in configs:
        if args.index_only or (args.only and book['id'] not in args.only):
            continue
        print('building', book['id'], flush=True)
        index[book['id']] = build_book(book, Path(args.books_dir), args.jobs)
    for book in configs:  # descriptive fields come from the configs even for books that were not rebuilt
        if book['id'] in index:
            index[book['id']].update({k: book.get(k) for k in META})
            bj = OUT / book['id'] / 'book.json'
            if bj.exists() and not (args.only and book['id'] in args.only):
                info = json.load(open(bj, encoding='utf-8'))
                if any(info.get(k) != book.get(k) for k in META):
                    info.update({k: book.get(k) for k in META})
                    json.dump(info, open(bj, 'w', encoding='utf-8'), ensure_ascii=False)
    series = ['irodori', 'soumatome', 'shinkanzen', 'buddy', 'newapproach', 'jlpt']
    configs.sort(key=lambda b: (-int(b.get('level', 'N0')[1:] or 0),
                                series.index(b['series']) if b.get('series') in series else len(series)))
    order = [b['id'] for b in configs]
    books = [index[i] for i in order if i in index]
    json.dump({'books': books}, open(index_path, 'w', encoding='utf-8'), ensure_ascii=False)
    print('books:', len(books))
    if args.prune:
        for d in OUT.iterdir():
            if d.is_dir() and d.name not in order:
                print('removing', d)
                shutil.rmtree(d)


if __name__ == '__main__':
    main()
