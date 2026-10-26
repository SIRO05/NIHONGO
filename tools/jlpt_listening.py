"""Cut the listening CD of a JLPT test into one file per question, by what the announcer says.

    .work/venv/bin/python -I tools/jlpt_listening.py "JLPT N3 2018 December_CD.mp3" out_folder/

Speech recognition (faster-whisper, offline) writes down the CD with times. The announcer says 「問題1」 at the start
of each part, then 「例」 and 「1番」「2番」… before every question. The CD is cut right before each of these, so the
files are 1-00.mp3 (問題1 例), 1-01.mp3 (問題1 1番) … — the import puts them into the 聴解 lesson, in this order.
The opening (instructions before 問題1) is 0-00.mp3. A list of the cuts is written to out_folder/cuts.txt.
"""
import json
import re
import subprocess
import sys
from pathlib import Path
from typing import NamedTuple

sys.path.insert(0, str(Path(__file__).parent))
from align_audio import load  # noqa: E402
from faster_whisper import WhisperModel  # noqa: E402

class Word(NamedTuple):
    start: float
    end: float
    word: str


class Seg:
    def __init__(self, start, end, text, words):
        self.start, self.end, self.text = start, end, text
        self.words = [w if isinstance(w, Word) else Word(**w) for w in words]


KANJI_NUM = {'午': 5, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10}
WORD_NUM = {'いち': 1, 'に': 2, 'さん': 3, 'よん': 4, 'し': 4, 'ご': 5, 'ろく': 6, 'なな': 7, 'しち': 7, 'はち': 8, 'きゅう': 9, 'じゅう': 10}


def num(s: str) -> int:
    s = s.translate(str.maketrans('０１２３４５６７８９', '0123456789'))
    if s.isdigit():
        return int(s)
    return KANJI_NUM.get(s) or WORD_NUM.get(s) or 0


MONDAI = re.compile(r'(?:問題|もんだい)\s*([0-9０-９一二三四五六七八九十]|いち|に|さん|よん|ご|ろく)')
BAN_ANY = re.compile(r'(?<![0-9０-９])([0-9０-９]{1,2}|[一二三四五六七八九十午]{1,2}|いち|に|さん|よん|ご|ろく|なな|はち|きゅう|じゅう)\s*(?:番|ばん|晩)(?!線|目|号|地|ご飯|御飯)')
BAN_START = re.compile(r'^\s*([0-9０-９]{1,2}|[一二三四五六七八九十午]{1,2}|いち|に|さん|よん|ご|ろく|なな|はち|きゅう|じゅう)\s*(?:番|ばん|晩)')
REI_ANY = re.compile(r'(?:^|[。、\s])(?:例|れい)(?:[。、\s]|$)')


def main():
    src, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    model = lambda: WhisperModel(sys.argv[3] if len(sys.argv) > 3 else 'small', device='cpu', compute_type='int8', cpu_threads=12)  # noqa: E731
    audio = load(src)
    total = len(audio) / 16000
    cache = out / 'asr.json'  # what was heard: kept, so the cuts can be made again without listening again
    if cache.is_file():
        seg_list = [Seg(**x) for x in json.loads(cache.read_text(encoding='utf-8'))]
    else:
        segs, _ = model().transcribe(audio, language='ja', beam_size=5, condition_on_previous_text=False, word_timestamps=True)
        seg_list = [Seg(s.start, s.end, s.text, [Word(w.start, w.end, w.word) for w in s.words or []]) for s in segs]
        cache.write_text(json.dumps([{'start': x.start, 'end': x.end, 'text': x.text, 'words': [w._asdict() for w in x.words]}
                                     for x in seg_list], ensure_ascii=False), encoding='utf-8')
    text, times = '', []  # everything said, with the time of each character
    for sg in seg_list:
        for w in sg.words:
            for c in w.word:
                text += c
                times.append(w.start)
        text += '。'
        times.append(sg.end)
    # markers anywhere in the text (with the time of their first character) and at the start of each phrase
    # (recognition sometimes writes 「5番」 only there): both, in time order
    marks = [(times[m.start()], 'mondai', num(m[1]), text[m.start():m.start() + 30]) for m in MONDAI.finditer(text)]
    marks += [(times[m.start()], 'ban', num(m[1]), text[m.start():m.start() + 30]) for m in BAN_ANY.finditer(text)]
    marks += [(times[m.start()], 'rei', 0, '') for m in REI_ANY.finditer(text)]
    starts, pos = [], 0
    for sg in seg_list:
        st = sg.text.strip()
        b = BAN_START.match(st)
        if b:
            marks.append((sg.start, 'ban', num(b[1]), st[:30]))
    marks.sort(key=lambda x: x[0])
    cuts, part, item = [(0.0, 0, 0, 'はじめ')], 0, -1
    for t, kind, n, ctx in marks:
        ctx = ctx.replace('。', ' ')
        if kind == 'mondai' and n == part + 1:  # the parts come in order: 問題1, 問題2…
            part, item = n, -1
            cuts.append((t, part, 0, ctx))
        elif not part and kind == 'ban' and n == 1:  # the CD starts with 「1番」 without announcing 問題1
            part, item = 1, 1
            cuts.append((t, part, item, ctx))
        elif part and kind == 'rei' and item < 0:
            item = 0
        elif part and kind == 'ban' and n == max(item, 0) + 1:  # 1番, 2番… in order: no 「3番線」 by chance
            item = n
            cuts.append((t, part, item, ctx))
        elif part and kind == 'ban' and n == max(item, 0) + 2 and item >= 1:
            # one number was not heard (「5番」 → 「午晩」): it starts after the longest pause between the two neighbours
            prev_t = cuts[-1][0]
            gaps = [(b.start - a.end, b.start) for a, b in zip(seg_list, seg_list[1:]) if prev_t + 5 < b.start < t - 5]
            if gaps:
                cuts.append((max(gaps)[1], part, item + 1, '(番号は聞き取れず — 間で区切り)'))
            item = n
            cuts.append((t, part, item, ctx))
    # the last question of a part much longer than the others hides one more (its 「6番」 was not heard): split it at
    # the longest pause in its middle
    ends = [c[0] for c in cuts[1:]] + [total]
    extra = []
    for i, (t, p, item, _) in enumerate(cuts):
        last_of_part = i + 1 == len(cuts) or cuts[i + 1][1] != p
        lens = [ends[j] - cuts[j][0] for j in range(len(cuts)) if cuts[j][1] == p and cuts[j][2] >= 1 and j != i]
        last_part = p == max(c[1] for c in cuts)  # the test's last question also holds 「これで聴解試験を終わります」
        if p and item >= 1 and last_of_part and not last_part and len(lens) >= 2:
            med = sorted(lens)[len(lens) // 2]
            if ends[i] - t > med * 1.7:
                gaps = [(b.start - a.end, b.start) for a, b in zip(seg_list, seg_list[1:])
                        if t + med * 0.6 < b.start < ends[i] - med * 0.4]
                if gaps:
                    extra.append((max(gaps)[1], p, item + 1, '(番号は聞き取れず — 長さと間で区切り)'))
    cuts = sorted(cuts + extra, key=lambda c: c[0])
    # one file per (part, item): a part's opening and its 例 are one file (the instructions + the example)
    files, seen = [], set()
    for i, (start, p, item, text) in enumerate(cuts):
        if (p, item) in seen:
            continue
        seen.add((p, item))
        files.append((max(0.0, start - 0.3), p, item, text))
    lines = []
    for i, (start, p, item, text) in enumerate(files):
        end = files[i + 1][0] if i + 1 < len(files) else total
        name = out / f'{p}-{item:02d}.mp3'
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{start:.2f}', '-to', f'{end:.2f}', '-i', str(src),
                        '-vn', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '96k', str(name)], check=True)
        lines.append(f'{name.name}\t{start:7.1f}-{end:7.1f}\t{text}')
    (out / 'cuts.txt').write_text('\n'.join(lines) + '\n', encoding='utf-8')
    print(f'{len(files)} files from {total / 60:.0f} min: ' + ', '.join(f"{p}-{i:02d}" for _, p, i, _ in files))


if __name__ == '__main__':
    main()
