"""Drafts of the tests of a textbook, made offline from its answer pages — the owner checks and confirms them
(«Проверить тест» in the lesson), and only then the test is shown in the lesson's «Тест» tab.

    .work/venv/bin/python -I tools/textbook_tests.py my-d7f53e5c            # show what it finds
    .work/venv/bin/python -I tools/textbook_tests.py my-d7f53e5c --save     # save the drafts (unit.testDraft)
    .work/venv/bin/python -I tools/textbook_tests.py --all --save

日本語総まとめ: every week ends with «7日目 実戦問題»; the answer pages at the end of the book («実戦問題 解答・解説»)
give, week after week, each 問題 with its page («問題1 (p.26～27)») and every question: its number in a box and the
right option in bold, in two columns. The answer pages are recognised again, larger (the import's recognition is too
rough for the small boxed digits), and read by position: the column of numbers, the column of answers, row by row.
So the key gives the test itself — the 問題, their pages and their questions, numbered as in the book.
What is not sure is marked (doubt): a number not read (counted on from the one before), an answer not read, a week whose
questions do not go on 1, 2, 3 …; the owner sees these first. Needs .work/venv (rapidocr).
"""
import argparse
import json
import re
import statistics
import subprocess
import sys
import time
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
BOOKS = ROOT / 'backend' / 'data' / 'books'
sys.path.insert(0, str(ROOT / 'tools'))
from build_tests import FROZEN, Z2H, flat, pages_lines  # noqa: E402

SCALE = 2


def ocr_page(eng, path: Path) -> list[list]:
    """[x, y, w, h, text] of a page image recognised SCALE times larger (in the page's own pixels)."""
    probe = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height',
                            '-of', 'csv=p=0', str(path)], capture_output=True, text=True, check=True).stdout.strip()
    w, h = (int(x) for x in probe.split(',')[:2])
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-vf', f'scale={w * SCALE}:{h * SCALE}:flags=lanczos',
                          '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True, check=True).stdout
    r = eng(np.frombuffer(raw, np.uint8).reshape(h * SCALE, w * SCALE, 3))
    out = []
    for box, txt in zip(r.boxes if r.boxes is not None else [], r.txts or []):
        xs, ys = [p[0] / SCALE for p in box], [p[1] / SCALE for p in box]
        out.append([min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys), txt])
    return out


def key_pages(book: dict, pages: list) -> list[int]:
    """The answer pages of the 実戦問題: after the last week's lessons, the pages that speak of 週 / 解答 / 問題."""
    weeks = [u for g in book['groups'] if re.match(r'第\s*\d+\s*週', g.get('title') or '') for u in g['units']]
    after = max((u['pages'][1] for u in weeks), default=0)
    def is_key(text: str) -> bool:
        return bool(re.search(r'解答|実戦|週', text) and re.search(r'問題|もんだい|週', text))
    out = [pn for pn in range(after + 1, len(pages) + 1) if is_key(flat(pages[pn - 1]))]
    # a page the import could not read at all, right after the answer pages, is recognised too
    return out + [pn for pn in range(max(out, default=len(pages)) + 1, len(pages) + 1) if not flat(pages[pn - 1]).strip()]


def is_answers(lines: list[list]) -> bool:
    text = ' '.join(l[4] for l in lines)
    return bool(re.search(r'週|問\s*[題题]', text)) and len(re.findall(r'(?<!\d)[1-4](?!\d)', text)) >= 5


def read_key(lines_by_page: list[list[list]]) -> list[tuple]:
    """The answer pages in reading order (column after column): ('week', n) | ('mondai', n, page) | ('q', n | None, a | None)."""
    seq = []
    for lines in lines_by_page:
        if not lines:
            continue
        width = max(l[0] + l[2] for l in lines)
        mid = width / 2
        for col in (0, 1):
            ls = [l for l in lines if (l[0] + l[2] / 2 < mid) == (col == 0)]
            # the column of the boxed numbers and the column of the answers: where the lone 1–2-digit tokens stand
            digits = [l for l in ls if re.fullmatch(r'\[?\d{1,2}\]?', l[4].translate(Z2H).strip()) and l[2] < width * 0.06]
            if not digits:
                continue
            # columns of lone digits (a page number or a stray digit is not one: a column has three or more)
            groups: list[list[float]] = []
            for x in sorted(l[0] for l in digits):
                if groups and x - groups[-1][-1] < 18:
                    groups[-1].append(x)
                else:
                    groups.append([x])
            cols = [g for g in groups if len(g) >= 3] or [max(groups, key=len)]
            box_x = statistics.median(cols[0])
            right = [g for g in groups if box_x + 18 < statistics.median(g) < box_x + 90 and len(g) >= 2]
            ans_x = statistics.median(max(right, key=len)) if right else box_x + 35
            # headings (週 / 問題 N (p.…)) and lines of answers written in one line, by their height on the page
            events: list[tuple[float, tuple]] = []
            used: set[int] = set()
            for l in ls:
                t = l[4].translate(Z2H)
                w = re.search(r'第\s*(\d{1,2})\s*週', t)
                if w:
                    events.append((l[1], ('week', int(w[1]))))
                m = re.search(r'問\s*[題题]\s*(\d)\s*[(（]?\s*p\.?\s*(\d{1,3})', t)
                if m:
                    events.append((l[1], ('mondai', int(m[1]), int(m[2]))))
            num = lambda l: re.fullmatch(r'\[?\d{1,3}\]?', l[4].translate(Z2H).strip())
            digits_only = lambda l: re.fullmatch(r'[\d\s\[\]|]+', l[4].translate(Z2H).strip())
            # «21 3 22 1 23 4 24 2 25 4»: several questions in one line (read in pieces: «213 21 234 24 2 25 4»)
            for l in ls:
                if id(l) in used or not digits_only(l) or abs(l[0] - box_x) > 16:
                    continue
                line = sorted([x for x in ls if digits_only(x) and abs(x[1] - l[1]) < max(10, l[3] * 0.5)], key=lambda x: x[0])
                toks = [t for x in line for t in re.findall(r'\d+', x[4].translate(Z2H))]
                if len(line) < 2 and len(toks) < 4 or line[-1][0] + line[-1][2] < ans_x + 120 or not toks or len(toks[0]) < 2:
                    continue
                used.update(id(x) for x in line)
                q, k, y = int(toks[0][:2]), 0, l[1]
                while k < len(toks):
                    t, qs = toks[k], str(q)
                    if t.startswith(qs) and len(t) == len(qs) + 1 and t[-1] in '1234':
                        events.append((y, ('q', q, int(t[-1]))))
                    elif t == qs and k + 1 < len(toks) and len(toks[k + 1]) == 1 and toks[k + 1] in '1234':
                        events.append((y, ('q', q, int(toks[k + 1]))))
                        k += 1
                    elif len(t) == len(qs) and t[0] == qs[0] and t[-1] in '1234':
                        events.append((y, ('q', None, int(t[-1]))))  # «21» for «[22]1»: the box half read
                    else:
                        events.append((y, ('q', None, None)))
                    q, k, y = q + 1, k + 1, y + 0.01
            # a boxed number and its answer: the answer beside it at the same height (each token used once)
            boxes = [l for l in ls if id(l) not in used and num(l) and abs(l[0] - box_x) < 16]
            answers = [l for l in ls if id(l) not in used and abs(l[0] - ans_x) < 16 and re.match(r'^[1-4](?!\d)', l[4].translate(Z2H).strip())]
            taken: set[int] = set()
            for b in sorted(boxes, key=lambda l: l[1]):
                near = [a for a in answers if id(a) not in taken and abs(a[1] - b[1]) < max(b[3], a[3]) * 0.9]
                a = min(near, key=lambda a: abs(a[1] - b[1]), default=None)
                if a is not None:
                    taken.add(id(a))
                q = int(re.sub(r'\D', '', b[4].translate(Z2H)))
                events.append((b[1], ('q', q, int(a[4].translate(Z2H).strip()[0]) if a is not None else None)))
            for a in answers:
                if id(a) not in taken:  # the box not read: only the answer
                    events.append((a[1], ('q', None, int(a[4].translate(Z2H).strip()[0]))))
            seq += [e for _, e in sorted(events, key=lambda e: e[0])]
    return seq


def drafts(seq: list[tuple]) -> dict[int, list[dict]]:
    """{week: blocks} — 問題 with their page and questions; numbers not read are counted on, unsure ones marked."""
    out: dict[int, list[dict]] = {}
    week, prev = None, 0
    for item in seq:
        if item[0] == 'week':
            week, prev = item[1], 0
            out.setdefault(week, [])
            continue
        if week is None:
            continue
        blocks = out[week]
        if item[0] == 'mondai':
            blocks.append({'title': f'問題{item[1]}', 'page': item[2], 'items': []})
            continue
        _, q, a = item
        if not blocks:
            blocks.append({'title': '問題', 'items': []})
        exp = prev + 1
        doubt = a is None
        if q is None:
            q, doubt = exp, True  # the box not read: counted on
        elif not exp <= q <= exp + 3:
            if a is None and q <= prev:
                continue  # a number of the explanation, read again
            q, doubt = exp, True  # misread (四 for 17, 1 for 10 …): counted on
        for missing in range(exp, q):  # rows not read at all
            blocks[-1]['items'].append({'n': missing, 'opts': 4, 'a': None, 'doubt': True})
        blocks[-1]['items'].append({'n': q, 'opts': 4, 'a': a, **({'doubt': True} if doubt else {})})
        prev = q
    return {w: [b for b in bl if b['items']] for w, bl in out.items()}


def run(book_id: str, save: bool, eng):
    if book_id in FROZEN:
        print(f'{book_id}: left as it is (frozen)')
        return
    d = BOOKS / book_id
    book = json.loads((d / 'book.json').read_text(encoding='utf-8'))
    if book.get('category') == 'exam':
        print(f'{book_id}: a JLPT test (tools/build_tests.py)')
        return
    weeks = {}
    for g in book['groups']:
        m = re.match(r'第\s*(\d+)\s*週', g.get('title') or '')
        u = next((u for u in g['units'] if u.get('label') == '7日目'), None) if m else None
        if u:
            weeks[int(m[1])] = u
    if not weeks:
        print(f'{book_id} «{book.get("title")}»: no 実戦問題 lessons')
        return
    pages = pages_lines(d)
    t = time.time()
    lines, kp = [], []
    for pn in key_pages(book, pages):
        got = ocr_page(eng, d / 'p' / f'{pn:04d}.webp')
        if is_answers(got):
            lines.append(got)
            kp.append(pn)
    found = drafts(read_key(lines))
    print(f'{book_id} «{book.get("title")}»: answer pages {kp} ({time.time() - t:.0f}s)')
    made = 0
    for w, u in sorted(weeks.items()):
        blocks = found.get(w)
        if not blocks:
            print(f'  第{w}週: not found in the answer pages')
            continue
        items = [it for b in blocks for it in b['items']]
        doubt = sum(1 for it in items if it.get('doubt'))
        print(f'  第{w}週 {u["id"]}: ' + '  '.join(f"{b['title']}(p.{b.get('page', '?')})[{''.join(str(it['a'] or '·') + ('?' if it.get('doubt') else '') for it in b['items'])}]" for b in blocks)
              + f'  — {len(items)} questions, {doubt} to check')
        if sum(1 for it in items if it['a']) < len(items) * 0.5 or len(items) < 5:
            print('    — too little read: no draft (the owner can make the test in the lesson editor)')
            continue
        if save:
            u['testDraft'] = {'blocks': blocks, 'keyPages': kp, 'made': time.strftime('%Y-%m-%d')}
            made += 1
    if save and made:
        (d / 'book.json').write_text(json.dumps(book, ensure_ascii=False), encoding='utf-8')
        print(f'  saved {made} drafts')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('books', nargs='*')
    ap.add_argument('--all', action='store_true')
    ap.add_argument('--save', action='store_true')
    a = ap.parse_args()
    ids = a.books or ([p.parent.name for p in sorted(BOOKS.glob('my-*/book.json'))] if a.all else [])
    if not ids:
        sys.exit(__doc__)
    from rapidocr import RapidOCR
    import logging
    logging.getLogger('RapidOCR').setLevel(logging.ERROR)
    eng = RapidOCR()
    for i in ids:
        run(i, a.save, eng)


if __name__ == '__main__':
    main()
