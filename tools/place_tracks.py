"""Put a book's CD tracks into their lessons by what the CD announces (「第1課」「2課」「Unit 3」 at the start of a track).

    .work/venv/bin/python -I tools/place_tracks.py my-630fe53a            # show what it would do
    .work/venv/bin/python -I tools/place_tracks.py my-630fe53a --save     # and save it into the book

For books whose pages do not print the track numbers (or whose PDF has no Japanese text): speech recognition
(faster-whisper "small", offline) listens to the first 12 seconds of every track. A track that starts with a lesson
announcement begins that lesson; the tracks after it belong to the same lesson until the next announcement. Lesson
numbers must grow (an announcement out of order is ignored), and a lesson is matched by the number in its label.
Tracks before the first announcement, and after the last one, stay where they are. What was heard is kept in
.work/heads/<book>.json, so running it again is instant.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
BOOKS = ROOT / 'backend' / 'data' / 'books'
DB = ROOT / 'backend' / 'nihongo.db'
KANJI = {'一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10}
# 「第6課」 is often heard as 「6か」「6日」「第6日」 (か / 課): all mean lesson 6 — but not 「6日目」 (day 6)
ANNOUNCE = re.compile(r'^\s*(?:第\s*)?([0-9０-９]{1,2}|[一二三四五六七八九十]{1,3})\s*(?:課|か|日)(?!目|[ぁ-ん]{2})|^\s*(?:Unit|ユニット|レッスン)\s*([0-9]{1,2})', re.I)
# tracks of a part of the book that is not a lesson (the conversation section at the back…): go to that part
SECTIONS = [(re.compile(r'^\s*(?:会話|かいわ|カイワ|かいま)'), re.compile(r'会話|kaiwa|conversation', re.I))]
# a track announced as reading practice (長文読解練習) belongs to the current lesson again
BACK_TO_LESSON = re.compile(r'^\s*\S{0,3}\s*読解\s*練習|^\s*長文')


def num(s: str) -> int:
    s = s.translate(str.maketrans('０１２３４５６７８９', '0123456789'))
    if s.isdigit():
        return int(s)
    n = 0
    for c in s:
        n = n * 10 if c == '十' and n else n
        n += 10 if c == '十' and not n else KANJI.get(c, 0) if c != '十' else 0
    return n


def heads(book_id: str, tracks: list[dict]) -> dict:
    cache = ROOT / '.work' / 'heads' / f'{book_id}.json'
    got = json.loads(cache.read_text(encoding='utf-8')) if cache.is_file() else {}
    todo = [t for t in tracks if t['id'] not in got]
    if todo:
        from faster_whisper import WhisperModel
        model = WhisperModel('small', device='cpu', compute_type='int8', cpu_threads=12)
        for i, t in enumerate(todo, 1):
            raw = subprocess.run(['ffmpeg', '-v', 'error', '-t', '12', '-i', str(BOOKS / book_id / t['file']), '-f', 's16le', '-ac', '1',
                                  '-ar', '16000', '-'], capture_output=True, check=True).stdout
            segs, _ = model.transcribe(np.frombuffer(raw, np.int16).astype(np.float32) / 32768, language='ja', beam_size=5)
            got[t['id']] = ''.join(s.text for s in segs)[:80]
            if i % 20 == 0:
                print(f'  heard {i}/{len(todo)}', flush=True)
                cache.parent.mkdir(parents=True, exist_ok=True)
                cache.write_text(json.dumps(got, ensure_ascii=False), encoding='utf-8')
        cache.parent.mkdir(parents=True, exist_ok=True)
        cache.write_text(json.dumps(got, ensure_ascii=False), encoding='utf-8')
    return got


def main():
    book_id, save = sys.argv[1], '--save' in sys.argv
    path = BOOKS / book_id / 'book.json'
    book = json.loads(path.read_text(encoding='utf-8'))
    units = [u for g in book['groups'] for u in g['units']]
    tracks = sorted((t for u in units for t in u.get('tracks') or []), key=lambda t: [int(x) if x.isdigit() else x for x in re.split(r'(\d+)', t['id'])])
    said = heads(book_id, tracks)
    lesson_of = {}
    for u in units:
        m = re.search(r'\d+', u['label'] or '')
        if re.fullmatch(r'U\d+', u['id']) and m:
            lesson_of.setdefault(int(m[0]), u)
    place, cur, last, in_section = {}, None, 0, None
    for t in tracks:
        m = ANNOUNCE.search(said.get(t['id'], ''))
        n = num(m[1] or m[2]) if m else 0
        if n and last <= n <= last + 3 and n in lesson_of:  # lessons go up (one or two announcements may be missed)
            cur, last = lesson_of[n], n
        heard = said.get(t['id'], '')
        section = next((u for rx, title in SECTIONS if rx.search(heard)
                        for u in units if title.search(f"{u['label']} {u['title']}")), None)
        if section:
            place[t['id']], in_section = section, section  # the lesson goes on after the section's tracks
        elif in_section and not n and not BACK_TO_LESSON.search(heard):
            place[t['id']] = in_section  # an unannounced track goes on with the section before it (会話 continued)
        elif cur:
            place[t['id']], in_section = cur, None
    moved = 0
    for t in tracks:
        target = place.get(t['id'])
        if not target:
            continue
        home = next(u for u in units if any(x['id'] == t['id'] for x in u.get('tracks') or []))
        if home is not target:
            home['tracks'] = [x for x in home['tracks'] if x['id'] != t['id']]
            target.setdefault('tracks', []).append(t)
            moved += 1
    for u in units:
        if u.get('tracks'):
            u['tracks'].sort(key=lambda t: [int(x) if x.isdigit() else x for x in re.split(r'(\d+)', t['id'])])
            if 'listening' not in u['skills']:
                u['skills'] = u['skills'] + ['listening']
    for g in book['groups']:  # an emptied "🎧 Audio" part disappears
        g['units'] = [u for u in g['units'] if u['id'] != 'AUDIO' or u.get('tracks')]
    book['groups'] = [g for g in book['groups'] if g['units']]
    for u in units:
        if u.get('tracks'):
            print(f"  {u['label']:>8} {u['title'][:20]:20} {', '.join(t['id'] for t in u['tracks'])}")
    print(f'{moved} tracks moved, {len(place)}/{len(tracks)} placed by announcements')
    if save:
        path.write_text(json.dumps(book, ensure_ascii=False), encoding='utf-8')
        print('saved')


if __name__ == '__main__':
    main()
