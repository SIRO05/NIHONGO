"""The official JLPT sample tests (問題例 N5–N1, free, built into the site): a test tab with every question, and every
listening question with its own recording.

    .work/venv/bin/python -I tools/jlpt_samples.py            # all levels → content-src/books/jlpt.json
    .work/venv/bin/python -I tools/jlpt_samples.py N3
    then: backend/.venv/bin/python tools/books/build_books.py --only jlpt-n3

The official sample recordings (jlpt.jp/samples, NxSample.mp3) are partial: some questions are only in the script.
  1. The script (Nx-script.pdf, a scan: RapidOCR, furigana left out by their size) is split into its questions
     (問題N, M番) with their lines (M: / F: speakers).
  2. The recording is cut per question (tools/jlpt_listening.py) and every piece is matched with the script: a piece
     goes to the question whose text it says (not to the number the recognition heard), so a recording never
     belongs to another situation.
  3. A question of the script with no recording is synthesised from the script (VOICEVOX: narrator, women and men with
     their own voices, tools/voicevox.py; without it Open JTalk at different pitches) and marked as such:
     «🤖 синтез по официальной скрипте, VOICEVOX:…» (the credit the voices ask for).
  4. The test of each part: the question numbers and their 問題 from the question booklet (Nx-mondai.pdf, read the
     same way), the answers from the official answer sheet (answerKey), the listening questions with their tracks.
"""
import difflib
import json
import re
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT.parent / 'books' / 'jlpt official'
SPEC = ROOT / 'content-src' / 'books' / 'jlpt.json'
PROOF = ROOT / 'content-src' / 'jlpt' / 'scripts.json'  # the script read by a person, all questions
Z2H = str.maketrans('０１２３４５６７８９：', '0123456789:')
THREE = {'N5': {3, 4}, 'N4': {3, 4}, 'N3': {4, 5}, 'N2': {4}, 'N1': {4}}  # 問題 with three options (the rest have four)
# booklet pages the recognition cannot read (vertical text): their 問題 set by hand, checked with the booklet
GROUP_FIX = {('N1', 'LANGREAD'): {'問題10': [22, 23, 24, 25], '問題11': [26, 27, 28]}}
SYNTH = '🤖 синтез по официальной скрипте (в официальной записи этого вопроса нет)'
SCRIPT_NOTE = 'официальная скрипта'


def ocr_rows(pdf: Path, dpi=170) -> list[list[str]]:
    """Every page as rows of text in reading order; furigana (lines much smaller than the text) left out."""
    import pymupdf
    from rapidocr import RapidOCR
    eng, pages = RapidOCR(), []
    for page in pymupdf.open(pdf):
        pix = page.get_pixmap(dpi=dpi)
        r = eng(np.frombuffer(pix.samples, np.uint8).reshape(pix.h, pix.w, pix.n)[:, :, :3])
        boxes = [(min(p[0] for p in b), min(p[1] for p in b), max(p[1] for p in b) - min(p[1] for p in b), t)
                 for b, t in zip(r.boxes if r.boxes is not None else [], r.txts or [])]
        if not boxes:
            pages.append([])
            continue
        hs = sorted(b[2] for b in boxes)
        body = float(hs[int(len(hs) * 0.75)])  # the height of the text (furigana are many but small)
        boxes = [b for b in boxes if b[2] >= body * 0.7]
        rows: list[list] = []
        for b in sorted(boxes, key=lambda b: b[1] + b[2] / 2):
            mid = b[1] + b[2] / 2
            if rows and abs(rows[-1][0] - mid) < body * 0.5:
                rows[-1][1].append(b)
            else:
                rows.append([mid, [b]])
        lines = [' '.join(x[3] for x in sorted(r[1], key=lambda x: x[0])).translate(Z2H) for r in rows]
        # a row of readings only (furigana that got through): hiragana words with spaces, no speaker, no punctuation
        pages.append([t for t in lines if not re.fullmatch(r'[ぁ-ゖー\s]{1,40}', t.strip()) or re.search(r'[。、？！]', t)])
    return pages


def script_items(pages: list[list[str]]) -> dict[tuple[int, int], list[str]]:
    """{(問題, 番): [lines]} — the example (例) of a 問題 is not a question and is left out."""
    items, cur, mondai = {}, None, 0
    for rows in pages:
        for row in rows:
            t = row.strip()
            if re.search(r'^[—\-–]\s*\d+\s*[—\-–]$|聴解スクリプト|^N\s*\d$|男性、|女性、', t):
                continue
            m = re.match(r'^問題\s*(\d)\s*(.*)$', t)
            if m:
                mondai, cur, t = int(m[1]), None, m[2].strip()
                if not t:
                    continue
            m = re.match(r'^(\d{1,2})\s*番\s*(.*)$', t)
            if m and mondai:
                cur = (mondai, int(m[1]))
                items[cur] = []
                t = m[2].strip()
            elif re.match(r'^例\b', t):
                cur = None
                continue
            if cur and t:
                items[cur].append(t)
    return items


def clean(s: str) -> str:
    return re.sub(r'[\s、。．，.!?！？「」『』（）()…・〜～:：]', '', s)


def similarity(a: str, b: str) -> float:
    a, b = clean(a), clean(b)
    if not a or not b:
        return 0.0
    m = difflib.SequenceMatcher(None, a, b, autojunk=False)
    return sum(x.size for x in m.get_matching_blocks()) / min(len(a), len(b))


def speak(lines: list[str], ban: int, dst: Path) -> str:
    """Synthesise one question from its script: «M番», the lines (narrator, women and men with their own voices), a pause
    before the options and after the end (time to answer, as on the CD). Returns the credit of the voices used.
    VOICEVOX (tools/voicevox.py) when installed, else Open JTalk at different pitches."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import voicevox as vv
    use_vv = vv.start()
    pcm, sr, used = [], 24000, []

    def say(text, voice, tone=0.0, pause=0.6):
        nonlocal sr
        text = re.sub(r'^(?:[MF]|男|女)\d?\s*[:：]', '', text).strip()
        if not re.search(r'[ぁ-んァ-ヶ一-鿿0-9]', text):
            return
        if use_vv:
            raw, sr = vv.synth(text, voice, speed=0.95, pre=0.05, post=0.05)
            x = np.frombuffer(raw, np.int16).astype(np.float64)
            used.append(voice)
        else:
            import pyopenjtalk
            x, sr = pyopenjtalk.tts(text, half_tone=tone, speed=0.95)
        pcm.append(x)
        pcm.append(np.zeros(int(sr * pause)))

    say(f'{ban}番', vv.NARRATOR, 0, 0.8)
    for line in lines:
        sp = re.match(r'^(M|F|男|女)(\d?)\s*[:：]', line)
        opt = re.match(r'^[1-4]\s*[.．、]', line)
        if opt and not sp:
            say(line, vv.NARRATOR, 0, 1.2)
        elif sp:
            man, second = sp[1] in ('M', '男'), sp[2] == '2'
            voice = (vv.MAN2 if second else vv.MAN) if man else (vv.WOMAN2 if second else vv.WOMAN)
            tone = -4.5 if man else 1.5 if second else 0.5
            say(line, voice, tone + (-1.5 if man and second else 0), 0.5)
        else:
            say(line, vv.NARRATOR, -1.0, 1.0)  # the narrator: context, the question
    pcm.append(np.zeros(int(sr * 3)))
    audio = np.clip(np.concatenate(pcm), -32768, 32767).astype(np.int16).tobytes()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(sr), '-ac', '1', '-i', '-', '-ar', '24000',
                    '-c:a', 'libmp3lame', '-b:a', '48k', str(dst)], input=audio, check=True)
    return vv.credit(*used) if used else 'Open JTalk (Mei)'


def asr_segments(listen: Path) -> list[tuple[float, float, str]]:
    """The recognised recording (tools/jlpt_listening.py keeps it in asr.json)."""
    d = json.loads((listen / 'asr.json').read_text(encoding='utf-8'))
    segs = d['segments'] if isinstance(d, dict) else d
    get = (lambda s: (s['start'], s['end'], s['text'])) if segs and isinstance(segs[0], dict) else (lambda s: (s[0], s[1], s[2]))
    return [get(x) for x in segs]


def booklet_blocks(pages: list[list[str]], numbers: list[str]) -> list[dict] | None:
    """The 問題 of the question booklet and the question numbers in it, in order — checked against the answer sheet."""
    want = [int(n) for n in numbers]
    out, mondai, expect, i = [], 0, want[0] if want else 1, 0
    for rows in pages:
        for row in rows:
            m = re.match(r'^(?:問題|もんだい)\s*(\d{1,2})', row.strip())
            if m:
                mondai = int(m[1])
                out.append({'title': f'問題{mondai}', 'items': []})
            # the next question number at the start of a row (recognition glues it to the text: «23日前から» = 2 + 3日前);
            # one or two numbers not read («11» read as «1») are in the same 問題 as the number found after them
            r = row.strip()
            starts = lambda q: r.startswith(str(q)) and not (len(str(q)) == 1 and re.match(rf'^{q}\d', r) and q * 10 <= max(want))
            for skip in range(3):
                # (a skip only to a number of 5 or more: options are numbered 1–4)
                if i + skip < len(want) and out and starts(want[i + skip]) and (skip == 0 or want[i + skip] >= 5):
                    out[-1]['items'] += want[i:i + skip + 1]
                    i += skip + 1
                    break
    out = [b for b in out if b['items']]
    if out and len(want) - i <= 2:  # the last one or two numbers misread («19» as «61»): they are in the last 問題
        out[-1]['items'] += want[i:]
        i = len(want)
    return out if i == len(want) else None


def main():
    levels = [a for a in sys.argv[1:] if re.fullmatch(r'N[1-5]', a)] or ['N5', 'N4', 'N3', 'N2', 'N1']
    spec = json.loads(SPEC.read_text(encoding='utf-8'))
    for lv in levels:
        book = next(b for b in spec if b['id'] == f'jlpt-{lv.lower()}')
        units = [u for g in book['groups'] for u in g['units']]
        listen_unit = next(u for u in units if u['id'] == 'LISTEN')
        folder = SRC / lv / 'listening'
        if not (folder / 'cuts.txt').is_file():
            folder.mkdir(exist_ok=True)
            subprocess.run([str(ROOT / '.work/venv/bin/python'), '-I', str(ROOT / 'tools/jlpt_listening.py'),
                            str(SRC / lv / f'{lv}Sample.mp3'), str(folder)], check=True)
        # 1) the script, question by question
        items = script_items(ocr_rows(SRC / lv / f'{lv}-script.pdf', dpi=300))
        proof = json.loads(PROOF.read_text(encoding='utf-8')).get(lv, {}) if PROOF.is_file() else {}
        for k, lines in proof.items():  # the script read by a person (the recognition is not sure of furigana over kanji)
            items[tuple(int(x) for x in k.split('-'))] = lines
        # 2) the recording, cut where the announcer says 問題N / M番; every piece goes to the script question it says
        segs = asr_segments(folder)
        marks = []  # (time, 問題 or None, 番 or None)
        mondai = 0
        for st, en, t in segs:
            m = re.match(r'^\W*問題\s*(\d)', t)
            if m:
                mondai = int(m[1])
                marks.append((st, mondai, 0))
                continue
            m = re.match(r'^\W*([0-9一二三四五六七八九十]{1,2}|いち|に|さん|よん|ご|ろく|なな|はち|きゅう)\s*(?:番|ばん|晩)', t.translate(Z2H))
            if m and mondai:
                said = {'いち': 1, 'に': 2, 'さん': 3, 'よん': 4, 'ご': 5, 'ろく': 6, 'なな': 7, 'はち': 8, 'きゅう': 9}.get(m[1])
                said = said or (int(m[1]) if m[1].isdigit() else '一二三四五六七八九十'.find(m[1][0]) + 1)
                marks.append((st, mondai, said))  # a question: which one, the text decides (the number heard helps)
        total = segs[-1][1] + 2 if segs else 0
        recorded: dict[tuple[int, int], tuple[float, float]] = {}
        heads: dict[int, tuple[float, float]] = {0: (0.0, marks[0][0] if marks else total)}
        report = []
        pieces = []  # (start, end, 問題, number heard, text heard)
        for i, (st, n, kind) in enumerate(marks):
            en = marks[i + 1][0] if i + 1 < len(marks) else total
            if kind == 0:
                heads[n] = (st, en)
                continue
            pieces.append([st, en, n, kind, ''.join(t for a2, b2, t in segs if a2 >= st - 0.2 and b2 <= en + 0.2)])
        # one piece ↔ one question: the best pairs first (the text decides, the number heard breaks ties)
        pairs = sorted(((similarity(' '.join(items[key]), p[4]) + (0.08 if key[1] == p[3] else 0), pi, key)
                        for pi, p in enumerate(pieces) for key in items if key[0] == p[2]), reverse=True)
        taken_p, taken_k = set(), set()
        for score, pi, key in pairs:
            if score < 0.35 or pi in taken_p or key in taken_k:
                continue
            taken_p.add(pi)
            taken_k.add(key)
            st, en = pieces[pi][0], pieces[pi][1]
            recorded[key] = (st - 0.3, en - 0.2)
            report.append(f'問題{key[0]} {key[1]}番: recorded ({st:.0f}–{en:.0f}s, match {score:.0%})')
        for pi, p in enumerate(pieces):  # a piece that is no question (instructions misheard as «1番»): back to what it follows
            if pi in taken_p:
                continue
            before = [k for k, v in recorded.items() if abs(v[1] + 0.2 - p[0]) < 0.5]
            if before:
                recorded[before[0]] = (recorded[before[0]][0], p[1] - 0.2)
            elif p[2] in heads and abs(heads[p[2]][1] - p[0]) < 0.5:
                heads[p[2]] = (heads[p[2]][0], p[1])
            report.append(f'{p[0]:.0f}s: «{p[4][:20]}» is no question of the script — joined to what it follows')
        # the files of the site: N-MM.mp3 — recorded where there is a recording, synthesised from the script otherwise
        out = folder / 'site'
        out.mkdir(exist_ok=True)
        for f in out.glob('*.mp3'):
            f.unlink()
        info, script_text = {}, {}
        mp3 = SRC / lv / f'{lv}Sample.mp3'
        cut = lambda a, b, dst: subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{max(0, a):.2f}', '-to', f'{b:.2f}', '-i', str(mp3),
                                                '-c:a', 'libmp3lame', '-b:a', '96k', str(dst)], check=True)
        for n, (a, b) in heads.items():  # the opening, and the instructions + example of every 問題
            cut(a, b, out / f'{n}-00.mp3')
            info[f'{n:02d}-00'] = {'label': '聴解・はじめに' if n == 0 else f'聴解 問題{n}・説明と例', 'kind': 'listening',
                                   'orig': {'file': f'{lv}Sample.mp3', 's': round(a, 2), 'e': round(b, 2)}}
        for key, lines in sorted(items.items()):
            n, q = key
            tid = f'{n:02d}-{q:02d}'
            dst = out / f'{n}-{q:02d}.mp3'
            if key in recorded:
                cut(*recorded[key], dst)
                info[tid] = {'label': f'聴解 問題{n}・{q}番', 'kind': 'listening',  # where it was cut from (shown to the user)
                             'orig': {'file': f'{lv}Sample.mp3', 's': round(recorded[key][0], 2), 'e': round(recorded[key][1], 2)}}
            else:
                voices = speak(lines, q, dst)
                info[tid] = {'label': f'聴解 問題{n}・{q}番 · 🤖', 'kind': 'listening', 'synthetic': True, 'credit': voices}
                report.append(f'{n}-{q:02d}: not in the official recording — synthesised from the script')
            script_text[tid] = (f"{SYNTH}, {info[tid]['credit']}\n" if key not in recorded else f'({SCRIPT_NOTE})\n') + '\n'.join(lines)
        # 3) the book description: the tracks, their labels and transcripts, the tests
        book['audio'] = {'dir': f'jlpt official/{lv}/listening/site', 'pattern': r'^(\d+)-(\d+)\.mp3$'}
        listen_unit['tracks'] = sorted(info)
        listen_unit['trackInfo'] = info
        listen_unit['scriptText'] = script_text
        listen_unit.pop('scriptPages', None)
        three = THREE[lv]
        blocks: dict[int, dict] = {}
        for k in listen_unit['answerKey']:
            m = re.match(r'問題(\d)-(\d+)(\(\d\))?', k['q'])
            n, q, sub = int(m[1]), int(m[2]), m[3] or ''
            bl = blocks.setdefault(n, {'title': f'問題{n}', 'items': [], 'track': f'{n:02d}-00'})
            bl['items'].append({'n': q if not sub else len(bl['items']) + 1, 'label': f'{q}{sub}' if sub else None,
                                'opts': 3 if n in three else 4, 'a': int(k['a']), 'track': f'{n:02d}-{q:02d}'})
        for bl in blocks.values():
            for it in bl['items']:
                if not it['label']:
                    it.pop('label')
        listen_unit['test'] = [blocks[n] for n in sorted(blocks)]
        booklet = ocr_rows(SRC / lv / f'{lv}-mondai.pdf', dpi=130)
        page0 = 0
        for u in units:
            if u['id'] in ('LISTEN', 'KEY') or not u.get('answerKey'):
                continue
            pages = booklet[u['pages'][0] - 1:u['pages'][1]]
            found = booklet_blocks(pages, [k['q'] for k in u['answerKey']])
            ans = {int(k['q']): int(k['a']) for k in u['answerKey']}
            if not found:  # the booklet could not be read well enough: one block, numbered as on the answer sheet
                found = [{'title': '問題', 'items': list(ans)}]
                report.append(f"{u['id']}: 問題 groups not read — one block")
            fix = GROUP_FIX.get((lv, u['id']), {})
            if fix:
                fixed = {q for qs in fix.values() for q in qs}
                found = [dict(b, items=[q for q in b['items'] if q not in fixed]) for b in found]
                found = [b for b in found if b['items']] + [{'title': t, 'items': qs} for t, qs in fix.items()]
                found.sort(key=lambda b: b['items'][0])
            u['test'] = [{'title': b['title'], 'items': [{'n': q, 'opts': 4, 'a': ans[q]} for q in b['items']]} for b in found]
            page0 += 1
        print(f'== {lv}: script {len(items)} questions, recorded {len(recorded)}, synthesised {len(items) - len(recorded)}')
        for r in report:
            print('  ', r)
        for u in units:
            if u.get('test'):
                print('  ', u['id'], ' '.join(f"{b['title']}[{','.join(str(i.get('label') or i['n']) for i in b['items'])}]" for b in u['test']))
    SPEC.write_text(json.dumps(spec, ensure_ascii=False, indent=1), encoding='utf-8')


if __name__ == '__main__':
    main()
