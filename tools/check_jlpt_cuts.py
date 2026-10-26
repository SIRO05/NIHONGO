"""Check (and fix) where the JLPT listening tracks are cut: every question track «問題N M番» must begin with the
announcer saying «M番» — not with the end of the question before it, and its announcement must not be left in the
track before.

    .work/venv/bin/python -I tools/check_jlpt_cuts.py my-8dc174ef             # show
    .work/venv/bin/python -I tools/check_jlpt_cuts.py my-8dc174ef --fix       # move the cuts and save
    .work/venv/bin/python -I tools/check_jlpt_cuts.py --all [--fix]

For each question track the first seconds are heard (faster-whisper "medium"); when they do not announce «M番» (also
as it is misheard: 「午晩」 for 5番, «6.» …), the end of the track before and the rest of this one are heard, each on
its own time line with silence filtering (one long recognition over the answer pauses would drift); where «M番» is
found is the right cut: the two files are joined and cut again there (ffmpeg, no re-encoding), their phrases and
transcripts are made again.
JLPT N3 2018 (my-63112254) is only checked, never changed (the owner asked so).
"""
import argparse
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
BOOKS = ROOT / 'backend' / 'data' / 'books'
sys.path.insert(0, str(ROOT / 'tools'))
from classify_tracks import DIGIT, num  # noqa: E402

FROZEN = {'my-63112254'}
NOTE = '🤖 распознано автоматически (возможны ошибки)'
RATE = 16000


def pcm(path: Path, ss: float = 0, t: float | None = None):
    cmd = ['ffmpeg', '-v', 'error', '-ss', f'{ss:.2f}'] + (['-t', f'{t:.2f}'] if t else []) + ['-i', str(path), '-f', 's16le', '-ac', '1', '-ar', str(RATE), '-']
    return np.frombuffer(subprocess.run(cmd, capture_output=True, check=True).stdout, np.int16).astype(np.float32) / 32768


def announces(text: str, m: int) -> int:
    """2 = «M番» (or 午晩 for 5番) at the start of the segment, 1 = «M.» (also how options look: weaker), 0 = not."""
    t = text.strip()
    if m == 5 and re.match(r'^\W*(?:午|ご)\s*晩', t):
        return 2
    h = re.match(rf'^\W*({DIGIT})\s*(番)?', t)
    if not h or num(h[1]) != m:
        return 0
    return 2 if h[2] else 1 if re.match(rf'^\W*{DIGIT}\s*[.．、]', t) else 0


def recut(d: Path, prev: dict, cur: dict, cut: float, hear) -> int:
    """Join the two files and cut them again at `cut` seconds; phrases and transcripts made again. → 1"""
    with tempfile.TemporaryDirectory() as tmp:
        lst = Path(tmp) / 'l.txt'
        lst.write_text(f"file '{d / prev['file']}'\nfile '{d / cur['file']}'\n")
        joined = Path(tmp) / 'j.mp3'
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', str(lst), '-c', 'copy', str(joined)], check=True)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(joined), '-t', f'{cut:.2f}', '-c', 'copy', str(d / prev['file'])], check=True)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{cut:.2f}', '-i', str(joined), '-c', 'copy', str(d / cur['file'])], check=True)
    for t in (prev, cur):
        audio = pcm(d / t['file'])
        s2 = hear(audio)
        t['duration'] = round(len(audio) / RATE, 2)
        t['segments'] = [[round(s[0], 2), round(s[1], 2)] for s in s2]
        t['script'] = NOTE + '\n' + '\n'.join(s[2] for s in s2)
    return 1


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('books', nargs='*')
    ap.add_argument('--all', action='store_true')
    ap.add_argument('--fix', action='store_true')
    ap.add_argument('--start', action='append', default=[], metavar='TRACK=SECONDS',
                    help='set by hand where a question starts, heard by a person: 03-02=96.1 = «2番» is at 96.1 s of the track '
                         'before (negative: … of this track) — for an announcement the recognition does not hear')
    a = ap.parse_args()
    manual = {k: float(v) for k, v in (x.split('=') for x in a.start)}
    from faster_whisper import WhisperModel
    model = WhisperModel('medium', device='cpu', compute_type='int8', cpu_threads=12)

    def hear(x, vad=False):
        segs, _ = model.transcribe(x, language='ja', beam_size=5, condition_on_previous_text=False, vad_filter=vad)
        return [(s.start, s.end, s.text.strip()) for s in segs]

    def find_ban(x, m):
        """Where «M番» is said in x: (time of its first word, text) — word times (silence filtered), the number found
        anywhere in a phrase (recognition often joins the announcement to what is said before it)."""
        segs, _ = model.transcribe(x, language='ja', beam_size=5, condition_on_previous_text=False, vad_filter=True, word_timestamps=True)
        words = [w for s in segs for w in (s.words or [])]
        text, at = '', []
        for w in words:
            at += [w.start] * len(w.word)
            text += w.word
        # «答えは1番です» (in the example) is an answer, not the start of a question: not followed by です / が / の
        rx = re.compile(rf'(?<![0-9０-９一二三四五六七八九十])({DIGIT})\s*番(?!\s*(?:です|でした|が|の|を|に|と))'
                        + (r'|(?:午|ご)\s*晩(?!\s*(?:です|が|の))' if m == 5 else ''))
        return [(at[h.start()], text[h.start():h.start() + 20]) for h in rx.finditer(text) if (h[1] and num(h[1]) == m) or not h[1]]

    ids = a.books or [p.parent.name for p in sorted(BOOKS.glob('my-*/book.json'))
                      if json.loads(p.read_text(encoding='utf-8')).get('category') == 'exam']
    for bid in ids:
        d = BOOKS / bid
        book = json.loads((d / 'book.json').read_text(encoding='utf-8'))
        tracks = {t['id']: t for g in book['groups'] for u in g['units'] for t in u.get('tracks') or []}
        moved = 0
        for tid in sorted(tracks):
            mm = re.fullmatch(r'(\d+)-(\d+)', tid)
            if not mm or int(mm[2]) == 0:
                continue
            n, m = int(mm[1]), int(mm[2])
            prev, cur = tracks.get(f'{n:02d}-{m - 1:02d}'), tracks[tid]
            if not prev:
                continue
            whole = pcm(d / prev['file'])  # the real length of the file
            real = len(whole) / RATE
            if tid in manual:  # a person heard it: the start is at this second of the track before
                shift, hit = manual[tid] - real, (0, 0, 'set by hand')
                print(f'  {bid} {tid}: the cut is {shift:+.1f}s off (set by hand)', flush=True)
                if a.fix and bid not in FROZEN:
                    cut = real + shift - 0.3
                    moved += recut(d, prev, cur, cut, hear)
                continue
            if manual:
                continue  # only the cuts given by hand
            # 1) the track itself: does it begin with «M番»? (each file heard on its own: long silences between a
            #    question and its options make the times of one long recognition drift)
            start = hear(pcm(d / cur['file'], 0, 10))
            if start and announces(start[0][2], m):
                continue
            tail = min(45.0, real)  # a 問題2 question is read before its pause: the announcement can be ~40 s before the cut
            # 2) its announcement left at the end of the track before?  3) or later in this track?
            in_prev = find_ban(whole[int((real - tail) * RATE):], m)
            in_cur = [x for x in find_ban(pcm(d / cur['file'], 0, 90), m) if x[0] > 1.0]
            if in_prev:
                shift, hit = in_prev[-1][0] - tail, (0, 0, in_prev[-1][1])
            elif in_cur:
                shift, hit = in_cur[0][0], (0, 0, in_cur[0][1])
            else:
                print(f'  {bid} {tid}: «{m}番» not heard at the start nor around the cut — left as it is', flush=True)
                continue
            print(f'  {bid} {tid}: the cut is {shift:+.1f}s off («{hit[2][:20]}»)', flush=True)
            if not a.fix or bid in FROZEN:
                continue
            moved += recut(d, prev, cur, real + shift - 0.3, hear)
        if moved:
            (d / 'book.json').write_text(json.dumps(book, ensure_ascii=False), encoding='utf-8')
        print(f'{bid} «{book.get("title")}»: {moved} cuts moved')


if __name__ == '__main__':
    main()
