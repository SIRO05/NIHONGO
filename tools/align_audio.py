"""Check (and correct) the audio of a word book: does every clip the site plays say its word / its example?

    .work/venv/bin/python -I tools/align_audio.py "../books/tango/N3 Tango 2000/N3 Tango 2000.words.tsv" "../books/tango/N3 Tango 2000/N3 Tango 2000_CD"
    … --fix                 also write the corrections into the .words.tsv
    … --fix --book my-…     and into that imported book (book.json), so the site plays the corrected clips at once

Every clip is cut out exactly as the site plays it (the seconds in the word list) and recognised on its own by speech
recognition (faster-whisper "small"; a doubtful clip is heard again by the more accurate "medium"). What it heard is
compared with what the clip should say (the word's reading / the example sentence), in kana. A clip that still does
not match is looked for nearby: the speech chunks of the recording around it (found by the pauses, 20 ms precision)
are recognised too, and the chunk that says the right thing becomes the clip — only when that is clearly better.
Recognising a whole track and matching it was tried first and is not used: its word times are often a second early.

Report: <word list>.align.txt — OK / corrected / still doubtful (for a human to listen to).
Setup (once): .work/venv/bin/pip install faster-whisper pykakasi
"""
import argparse
import csv
import difflib
import json
import re
import subprocess
import time
from pathlib import Path

import numpy as np
import pykakasi
from faster_whisper import WhisperModel

KKS = pykakasi.kakasi()
RATE = 16000


def kana(s: str) -> str:
    """Hiragana only (no punctuation, brackets, long marks, small kana), for comparing what is said and what is printed."""
    h = ''.join(x['hira'] for x in KKS.convert(re.sub(r'（.*?）|\(.*?\)', '', s)))
    h = re.sub(r'[^ぁ-ゖ]', '', h)
    return h.translate(str.maketrans('ぁぃぅぇぉっゃゅょゎ', 'あいうえおつやゆよわ'))


def load(path: Path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-f', 's16le', '-ac', '1', '-ar', str(RATE), '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.int16).astype(np.float32) / 32768


def chunks(audio, frame=0.02, gap=0.25):
    """Speech chunks [(start, end)] between pauses of at least `gap` seconds."""
    n = int(RATE * frame)
    rms = np.sqrt(np.mean(audio[:len(audio) // n * n].reshape(-1, n) ** 2, axis=1))
    loud = rms > max(0.01, np.percentile(rms, 95) * 0.08)
    out, start, quiet = [], None, 0
    for i, v in enumerate(loud):
        if v:
            start = i if start is None else start
            quiet = 0
        elif start is not None:
            quiet += 1
            if quiet * frame >= gap:
                out.append((start * frame, (i - quiet + 1) * frame))
                start, quiet = None, 0
    if start is not None:
        out.append((start * frame, len(loud) * frame))
    return out


def span(t: str):
    m = re.fullmatch(r'(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)', t or '')
    return (float(m[1]), float(m[2])) if m else None


class Ear:
    """Recognises a piece of audio; the fast model first, the accurate one for doubtful pieces."""

    def __init__(self):
        self.fast = WhisperModel('small', device='cpu', compute_type='int8', cpu_threads=12)
        self._slow = None

    def slow(self):
        self._slow = self._slow or WhisperModel('medium', device='cpu', compute_type='int8', cpu_threads=12)
        return self._slow

    def hear(self, audio, a, b, accurate=False):
        x = audio[int(max(0, a) * RATE):int(b * RATE)]
        pad = np.zeros(RATE // 2, np.float32)  # a little silence around: recognition works better
        model = self.slow() if accurate else self.fast
        segs, _ = model.transcribe(np.concatenate([pad, x, pad]), language='ja', beam_size=5, condition_on_previous_text=False)
        return ''.join(s.text for s in segs)


def score(expected: list[str], heard: str) -> float:
    """How well the heard text matches the best of the expected texts (reading, written form), 0…1."""
    h = kana(heard)
    return max((difflib.SequenceMatcher(None, kana(e), h, autojunk=False).ratio() for e in expected if kana(e)), default=0)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('tsv')
    ap.add_argument('cd')
    ap.add_argument('--fix', action='store_true')
    ap.add_argument('--book', help='imported book (my-…) to correct too')
    args = ap.parse_args()
    tsv, cd = Path(args.tsv), Path(args.cd)
    rows = list(csv.DictReader(open(tsv, encoding='utf-8'), delimiter='\t', quoting=csv.QUOTE_NONE))
    cols = list(rows[0].keys())
    ear, t0 = Ear(), time.time()
    ok, fixed, doubt = 0, [], []
    tracks = sorted({r['audio'] for r in rows if r.get('audio')})
    for n, track in enumerate(tracks, 1):
        audio = load(cd / track)
        speech = chunks(audio)
        # quick first look: the whole track once; a clip whose time holds the right text needs no more listening
        segs, _ = ear.fast.transcribe(audio, language='ja', beam_size=5, condition_on_previous_text=False, vad_filter=True)
        whole = [(sg.start, sg.end, sg.text) for sg in segs]
        for r in (r for r in rows if r['audio'] == track):
            for field, expected in (('word_time', [r['reading'], r['word']]), ('example_time', [r['example']])):
                cur = span(r.get(field, ''))
                if not cur or not expected[0]:
                    continue
                quick = ''.join(t for a, b, t in whole if cur[0] - 0.3 <= (a + b) / 2 <= cur[1] + 0.3)
                if score(expected, quick) >= 0.75:
                    ok += 1
                    continue
                s = score(expected, ear.hear(audio, *cur))
                if s < 0.6:  # doubtful: hear it again, carefully
                    s = max(s, score(expected, ear.hear(audio, *cur, accurate=True)))
                if s >= 0.6:
                    ok += 1
                    continue
                fix = repair(ear, audio, speech, cur, expected, s)
                if fix:
                    new, conf, why = fix
                    fixed.append(f"{track}\t{r['no']}\t{r['word']}\t{field}\t{r[field]} → {new}\tmatch {s:.0%} → {conf:.0%}{why}")
                    print('    corrected:', fixed[-1], flush=True)
                    r[field] = new
                else:
                    doubt.append(f"{track}\t{r['no']}\t{r['word']}\t{field}\t{r[field]}\tmatch {s:.0%}")
                    print('    doubtful:', doubt[-1], flush=True)
        print(f'  {n}/{len(tracks)} {track}  ok {ok}, corrected {len(fixed)}, doubtful {len(doubt)}  ({time.time() - t0:.0f}s)', flush=True)
    report = tsv.with_name(tsv.name.replace('.words.tsv', '') + '.align.txt')
    report.write_text(f'OK: {ok}\n\nCORRECTED ({len(fixed)})\n' + '\n'.join(fixed) + f'\n\nDOUBTFUL — listen to them ({len(doubt)})\n'
                      + '\n'.join(doubt) + '\n', encoding='utf-8')
    if args.fix and fixed:
        with open(tsv, 'w', encoding='utf-8', newline='') as f:
            f.write('\t'.join(cols) + '\n')
            for r in rows:
                f.write('\t'.join(r[c] or '' for c in cols) + '\n')
        if args.book:
            fix_book(args.book, rows)
    print(f'{ok} clips right, {len(fixed)} corrected, {len(doubt)} doubtful — {report}')


def repair(ear, audio, speech, cur, expected, s):
    """A clip that does not say its text: (new 'start-end', match, why) found in the recording around it, or None.
    1) the clip says more than the card (a dialogue / second example the card does not show): keep the stretch of
       whole sentences inside it that says exactly the card's text; 2) look nearby: speech chunks (or a chunk + its
       neighbour) within 6 s. The fast model finds the likely piece, the accurate one confirms it."""
    inside = [c for c in speech if c[0] >= cur[0] - 0.1 and c[1] <= cur[1] + 0.1]
    spans = [(inside[i][0], inside[j][1]) for i in range(len(inside)) for j in range(i, len(inside)) if (i, j) != (0, len(inside) - 1)]
    part = max(((score(expected, ear.hear(audio, a - 0.08, b + 0.15)), a, b) for a, b in spans), default=(0, 0, 0))
    if part[0] >= 0.75 and part[0] > s + 0.15:
        conf = score(expected, ear.hear(audio, part[1] - 0.08, part[2] + 0.15, accurate=True))
        if conf >= 0.75:
            return f'{max(0, part[1] - 0.08):.2f}-{part[2] + 0.15:.2f}', conf, ' (the CD said more than the card)'
    near = [c for c in speech if c[1] > cur[0] - 6 and c[0] < cur[1] + 6]
    cands = near + [(a[0], b[1]) for a, b in zip(near, near[1:]) if b[0] - a[1] < 0.6]
    best = max(((score(expected, ear.hear(audio, a - 0.08, b + 0.15)), a, b) for a, b in cands), default=(0, 0, 0))
    if best[0]:
        best = (score(expected, ear.hear(audio, best[1] - 0.08, best[2] + 0.15, accurate=True)), best[1], best[2])
    if best[0] >= 0.75 and best[0] > s + 0.3:
        return f'{max(0, best[1] - 0.08):.2f}-{best[2] + 0.15:.2f}', best[0], ''
    return None


def fix_book(book_id: str, rows):
    """Put the corrected seconds into the imported book (its words keep their numbers)."""
    path = Path(__file__).resolve().parent.parent / 'backend' / 'data' / 'books' / book_id / 'book.json'
    book = json.loads(path.read_text(encoding='utf-8'))
    by_no = {int(r['no']): r for r in rows if r.get('no', '').isdigit()}
    for g in book['groups']:
        for u in g['units']:
            for w in u.get('words') or []:
                r = by_no.get(w['n'])
                if r:
                    for field, key in (('word_time', 'wt'), ('example_time', 'et')):
                        sp = span(r[field])
                        if sp:
                            w[key] = [sp[0], sp[1]]
    path.write_text(json.dumps(book, ensure_ascii=False), encoding='utf-8')
    print(f'book {book_id} updated')


if __name__ == '__main__':
    main()
