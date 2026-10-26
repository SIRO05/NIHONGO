"""What each audio track of a book is, so that the player never mixes them up: a text read aloud, a listening task
(聴解), a dialogue (会話), an exercise, words, grammar examples — with a label the user sees («聴解 問題3・2番»).

    .work/venv/bin/python -I tools/classify_tracks.py my-630fe53a            # show what it finds
    .work/venv/bin/python -I tools/classify_tracks.py my-630fe53a --save     # save it into the book (+ transcripts)
    .work/venv/bin/python -I tools/classify_tracks.py --all --save           # every imported book with CD audio

How: speech recognition (faster-whisper "small", offline) writes down every track (kept in .work/asr/<book>.json, so
a second run is instant); then
  • a track that announces 問題 / N番 / 例 / 聴解 (also as the recognition mishears it: 長海, 上海, 町会…) is a listening
    task, and the tracks after it in the same lesson too, until another part is announced;
  • a track announcing 会話 is a dialogue; 練習 / 練習問題 — an exercise; 例文 — grammar examples;
  • a track whose sentences are found in the text of the lesson's pages is that text read aloud (本文);
  • word books (category vocab): words.
A track that reads the text and then announces 問題 in the middle is cut there into two tracks (ffmpeg), so a text
and a listening task never share one track. The transcript becomes the track's script (marked as recognised).
Synthesised tracks (🤖, tools/tts_book.py) are texts read aloud: kind "reading", synthetic.
"""
import argparse
import difflib
import json
import re
import sqlite3
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BOOKS = ROOT / 'backend' / 'data' / 'books'
DB = ROOT / 'backend' / 'nihongo.db'
CACHE = ROOT / '.work' / 'asr'
NOTE = '🤖 распознано автоматически (возможны ошибки)'
DIGIT = r'[0-9０-９一二三四五六七八九十]+'
LISTEN = re.compile(rf'^\W*(?:第?\s*{DIGIT}\s*(?:課|か|日)\W*)?(?:聴解|ちょうかい|長海|上海|町会|聴会|兆回|調解|頂戒|聴海)|問題\s*{DIGIT}|^\W*{DIGIT}\s*番|^\W*例\W|聞いて.{{0,30}}(?:選んで|答えて|ください)')
DIALOGUE = re.compile(rf'^\W*(?:第?\s*{DIGIT}\s*(?:課|か|日)\W*)?(?:会話|かいわ)')
EXERCISE = re.compile(rf'^\W*(?:第?\s*{DIGIT}\s*(?:課|か|日)\W*)?(?:練習|れんしゅう)')
EXAMPLES = re.compile(rf'^\W*(?:第?\s*{DIGIT}\s*(?:課|か|日)\W*)?(?:例文|文型)')
# where a listening task begins inside a text track: only an announcement at the start of a sentence
CUT = re.compile(rf'^\W*(?:第?\s*{DIGIT}\s*(?:課|か|日)\W*)?(?:問題\s*{DIGIT}|聴解|ちょうかい|長海|上海|町会|調解|ミニテスト)')
SECTION = re.compile(rf'^\W*(?:{DIGIT}\s*(?:課|か|日)|第\s*{DIGIT}\s*(?:課|日)|Unit\s*\d+)', re.I)  # 課 is often heard as か / 日
READING = re.compile(rf'^\W*(?:第?\s*{DIGIT}\s*(?:課|か|日)\W*)?(?:長文|読解|どっかい|本文|ほんぶん)')
MONDAI = re.compile(rf'問題\s*({DIGIT})')
BAN = re.compile(rf'(?:^|\W)({DIGIT})\s*番')
NUM = str.maketrans('０１２３４５６７８９', '0123456789')
KANJI_NUM = {'一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10}


def num(s: str) -> int:
    s = s.translate(NUM)
    if s.isdigit():
        return int(s)
    n = 0
    for c in s:
        n = n * 10 if c == '十' and n else n
        n += 10 if c == '十' and not n else KANJI_NUM.get(c, 0) if c != '十' else 0
    return n


def transcribe(book_id: str, tracks: list[dict]) -> dict:
    cache = CACHE / f'{book_id}.json'
    got = json.loads(cache.read_text(encoding='utf-8')) if cache.is_file() else {}
    for t in tracks:  # a track already recognised when it was made (its script line by line = its phrases): no need to listen again
        lines = [x for x in (t.get('script') or '').split('\n') if x and not x.startswith('🤖')]
        if t['id'] not in got and lines and len(lines) == len(t.get('segments') or []):
            got[t['id']] = [[a, b, x] for (a, b), x in zip(t['segments'], lines)]
    todo = [t for t in tracks if t['id'] not in got]
    if todo:
        import numpy as np
        from faster_whisper import WhisperModel
        model = WhisperModel('small', device='cpu', compute_type='int8', cpu_threads=12)
        for i, t in enumerate(todo, 1):
            raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(BOOKS / book_id / t['file']), '-f', 's16le', '-ac', '1', '-ar', '16000', '-'],
                                 capture_output=True, check=True).stdout
            segs, _ = model.transcribe(np.frombuffer(raw, np.int16).astype(np.float32) / 32768, language='ja', beam_size=5,
                                       vad_filter=True, condition_on_previous_text=False)
            got[t['id']] = [[round(s.start, 2), round(s.end, 2), s.text.strip()] for s in segs]
            if i % 10 == 0 or i == len(todo):
                cache.parent.mkdir(parents=True, exist_ok=True)
                cache.write_text(json.dumps(got, ensure_ascii=False), encoding='utf-8')
                print(f'  {book_id}: heard {i}/{len(todo)}', flush=True)
    return got


def page_text(d: Path) -> list[str]:
    if (d / 'text.json').is_file():
        text = json.loads((d / 'text.json').read_text(encoding='utf-8'))
        if sum(1 for t in text if len(t) >= 20) >= max(1, len(text) * 0.3):
            return text
    if (d / 'ocr.json').is_file():
        return [''.join(l[4] for l in sorted(p, key=lambda l: (l[1], l[0]))) for p in json.loads((d / 'ocr.json').read_text(encoding='utf-8'))['pages']]
    return []


def norm(s: str) -> str:
    return re.sub(r'[\s、。．，,.!?！？「」『』（）()・…ー\-]', '', s)


def read_aloud(segments: list, pages: list[str]) -> float:
    """Share of the track's sentences found in the pages' text (fuzzy: recognition and OCR both make mistakes)."""
    text = norm(''.join(pages))
    if not text:
        return 0.0
    sents = [norm(s[2]) for s in segments if len(norm(s[2])) >= 6]
    if not sents:
        return 0.0
    found = 0
    for s in sents:
        m = difflib.SequenceMatcher(None, text, s, autojunk=False).find_longest_match(0, len(text), 0, len(s))
        found += m.size >= max(5, len(s) * 0.5)
    return found / len(sents)


def label_of(text: str, kind: str, part: str) -> str:
    if kind == 'listening':
        m, b = MONDAI.search(text[:60]), BAN.search(text[:20])
        bits = [part or '聴解'] + ([f'問題{num(m[1])}'] if m else []) + ([f'{num(b[1])}番'] if b else ([] if m else []))
        if re.match(r'^\W*例\W', text):
            bits.append('例')
        return '・'.join(dict.fromkeys(bits))
    return {'reading': '本文（テキスト）', 'dialogue': '会話', 'exercise': '練習', 'grammar': '例文', 'words': '単語'}.get(kind, '')


def classify(book: dict, asr: dict, pages: list[str]) -> list[tuple[dict, dict, str, str, float | None]]:
    """[(unit, track, kind, label, cut_at)] — cut_at: seconds where a listening task starts inside a text track."""
    out = []
    vocab = book.get('category') == 'vocab'
    exam = book.get('category') == 'exam'
    for g in book['groups']:
        for u in g['units']:
            part, part_kind = '', ''
            mondai, ban = 0, 0  # the 問題 announced last in this lesson and the last question number heard
            upages = pages[u['pages'][0] - 1:u['pages'][1]] if pages else []
            for t in u.get('tracks') or []:
                segs = asr.get(t['id']) or []
                head = ''.join(s[2] for s in segs if s[0] < 15)
                cut = None
                if vocab:
                    kind = 'words'
                elif exam:
                    kind = 'listening'
                elif LISTEN.search(head):
                    kind, part = 'listening', '聴解ミニテスト' if 'ミニテスト' in head or 'ミニ' in head else '聴解'
                elif READING.search(head):
                    kind = 'reading'
                elif DIALOGUE.search(head):
                    kind = 'dialogue'
                elif EXERCISE.search(head):
                    kind = 'exercise'
                elif EXAMPLES.search(head):
                    kind = 'grammar'
                elif SECTION.search(head):
                    kind = 'reading' if read_aloud(segs, upages) >= 0.4 else 'listening' if part_kind == 'listening' else 'reading'
                    part = ''
                elif part_kind:
                    kind = part_kind  # nothing announced: the part before goes on (問題 1番, 2番…; the text's next part)
                else:  # the first track of a lesson, not announced: a text read aloud unless it is not in the pages
                    kind = 'listening' if upages and segs and read_aloud(segs, upages) < 0.1 and LISTEN.search(''.join(x[2] for x in segs)) else 'reading'
                if kind == 'reading':  # a text that ends in a listening task: cut there
                    later = next((s for s in segs if s[0] > 8 and CUT.search(s[2])), None)
                    if later:
                        cut = later[0]
                part_kind = 'listening' if cut else kind
                label = label_of(head, kind, part)
                if kind == 'listening':  # 問題 goes on until another is announced; a number not heard follows the last
                    mm, bb = MONDAI.search(head[:60]), BAN.search(head[:20])
                    if mm:
                        mondai, ban = num(mm[1]), 0
                    if bb:
                        ban = num(bb[1])
                    elif not mm and ban:
                        ban += 1
                    elif mm:
                        ban = 1 if re.search(r'1\s*番|一番', head) else 0
                    bits = [part or '聴解'] + ([f'問題{mondai}'] if mondai else []) + ([f'{ban}番'] if ban else [])
                    label = '・'.join(bits[:1]) + (' ' + '・'.join(bits[1:]) if len(bits) > 1 else '')
                else:
                    mondai, ban = 0, 0
                m = re.fullmatch(r'(\d+)-(\d+)', t['id'])
                if exam and m:  # JLPT tracks are cut per question (tools/jlpt_listening.py): the file name says which
                    n, q = int(m[1]), int(m[2])
                    label = '聴解・はじめに' if n == 0 else f'聴解 問題{n}・説明と例' if q == 0 else f'聴解 問題{n}・{q}番'
                out.append((u, t, kind, label, cut))
    return out


def split_track(book_id: str, t: dict, at: float) -> dict:
    """Cut a track into two files at `at` seconds; the second one is returned as a new track (id + 'b')."""
    d = BOOKS / book_id
    src = d / t['file']
    stem = src.with_suffix('')
    first, second = Path(f'{stem}-a.mp3'), Path(f'{stem}-b.mp3')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(src), '-t', f'{at:.2f}', '-c', 'copy', str(first)], check=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{at:.2f}', '-i', str(src), '-c', 'copy', str(second)], check=True)
    new = dict(t, id=f"{t['id']}b", file=str(second.relative_to(d)), duration=round(t['duration'] - at, 2),
               segments=[[round(a - at, 2), round(b - at, 2)] for a, b in t.get('segments', []) if a >= at])
    t.update(file=str(first.relative_to(d)), duration=round(at, 2), segments=[s for s in t.get('segments', []) if s[1] <= at])
    return new


# books the owner asked never to change (JLPT N3 2018, imported and sorted correctly by hand)
FROZEN = {'my-63112254'}


def run(book_id: str, save: bool):
    if book_id in FROZEN:
        print(f'{book_id}: left as it is (frozen)')
        return
    d = BOOKS / book_id
    book = json.loads((d / 'book.json').read_text(encoding='utf-8'))
    tracks = [t for g in book['groups'] for u in g['units'] for t in u.get('tracks') or []]
    if not tracks:
        return
    synth = [t for t in tracks if t.get('kind') == 'tts' or t.get('synthetic')]
    for t in synth:  # 🤖 tracks read the lesson's text (tools/tts_book.py leaves exercises out)
        t.update(kind='reading', synthetic=True, label='本文（テキスト）・🤖 合成音声')
    real = [t for t in tracks if t not in synth]
    asr = transcribe(book_id, real) if real and book.get('category') not in ('vocab', 'exam') else {}
    pages = page_text(d)
    counts = {}
    for u, t, kind, label, cut in classify(book, asr, pages):
        if t in synth:
            continue
        t['kind'], t['label'] = kind, label
        segs = asr.get(t['id']) or []
        if segs and not t.get('script'):
            t['script'] = NOTE + '\n' + '\n'.join(s[2] for s in segs)
        counts[kind] = counts.get(kind, 0) + 1
        print(f"  {u['label'][:8]:8} {t['id']:>6} {kind:10} {label:18} {''.join(s[2] for s in segs)[:40]}" + (f'  ✂ {cut:.1f}s' if cut else ''))
        if cut and save:
            new = split_track(book_id, t, cut)
            new['kind'], new['label'] = 'listening', label_of(next((s[2] for s in segs if s[0] >= cut), ''), 'listening', '聴解')
            if segs:
                t['script'] = NOTE + '\n' + '\n'.join(s[2] for s in segs if s[0] < cut)
                new['script'] = NOTE + '\n' + '\n'.join(s[2] for s in segs if s[0] >= cut)
            u['tracks'].insert(u['tracks'].index(t) + 1, new)
    print(f'{book_id} «{book.get("title")}»: {counts} + {len(synth)} synthetic')
    if save:
        (d / 'book.json').write_text(json.dumps(book, ensure_ascii=False), encoding='utf-8')
        db = sqlite3.connect(DB)
        row = db.execute('select meta from imported_books where id=?', (book_id,)).fetchone()
        if row:
            meta = json.loads(row[0] or '{}')
            meta['tracks'] = sum(len(u.get('tracks') or []) for g in book['groups'] for u in g['units'])
            db.execute('update imported_books set meta=? where id=?', (json.dumps(meta, ensure_ascii=False), book_id))
            db.commit()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('books', nargs='*')
    ap.add_argument('--all', action='store_true')
    ap.add_argument('--save', action='store_true')
    a = ap.parse_args()
    ids = a.books or ([p.parent.name for p in sorted(BOOKS.glob('my-*/book.json'))] if a.all else [])
    if not ids:
        sys.exit(__doc__)
    for i in ids:
        run(i, a.save)


if __name__ == '__main__':
    main()
