"""Find where a word / example is said in a book's track, around where it was cut (the «🔎 Найти автоматически»
button of the sound editor): speech recognition hears the pieces of speech near [start, end] and the one that says the
card's text is returned.

    .work/venv/bin/python -I tools/find_clip.py TRACK START END TEXT [WRITTEN]   → {"start": …, "end": …, "score": …}
"""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from align_audio import RATE, Ear, chunks, repair, score  # noqa: E402

AROUND = 12.0  # seconds heard before and after the clip


def main():
    track, start, end, text = Path(sys.argv[1]), float(sys.argv[2]), float(sys.argv[3]), sys.argv[4]
    expected = [text] + sys.argv[5:6]
    off = max(0.0, start - AROUND)
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-ss', f'{off:.2f}', '-t', f'{end - start + 2 * AROUND:.2f}', '-i', str(track),
                          '-f', 's16le', '-ac', '1', '-ar', str(RATE), '-'], capture_output=True, check=True).stdout
    audio = np.frombuffer(raw, np.int16).astype(np.float32) / 32768
    ear = Ear()
    cur = (start - off, end - off)
    s = score(expected, ear.hear(audio, *cur))
    fix = repair(ear, audio, chunks(audio), cur, expected, s)
    if fix:
        a, b = (float(x) for x in fix[0].split('-'))
        print(json.dumps({'start': round(a + off, 2), 'end': round(b + off, 2), 'score': round(fix[1], 2)}))
    else:
        print(json.dumps({'start': start, 'end': end, 'score': round(s, 2), 'same': True}))


if __name__ == '__main__':
    main()
