"""Tests of a book, numbered as in the book, with the right answers found in its answer pages — for the «Тест» tab:
the user picks an option and sees at once whether it is right (green) or wrong (red, the right one framed green).

    backend/.venv/bin/python tools/build_tests.py my-f1138e34            # show what it finds
    backend/.venv/bin/python tools/build_tests.py my-f1138e34 --save     # save into the book (unit.test)
    backend/.venv/bin/python tools/build_tests.py --all --save

JLPT tests (category exam): the parts and the number of questions of every 問題 are those of the JLPT (TEMPLATES);
the answers are read from the book's answer pages in any of the forms found in the books:
  • a table: a row of question numbers with the answers under them (the positions of the recognised text are used),
  • «题号 1 2 3 … 答案 3 2 1 …», «問題Ⅲ 1 4 3 4 …» (answers in order), «12 正解：3» / «1番 正解：2» (one by one).
A 問題 is given its answers only when exactly its number of questions is found (otherwise the test is shown as a
self-check, without colouring). 聴解 questions get their recordings (tracks 問題-番: 01-02 = 問題1 2番).
The 問題 of a book keep its own numbering when it differs from the usual form (2020–2023: 文法 問題3 has 4 questions):
read from the 問題 titles of the answer pages, the booklet («(19)から(22)») or «問題Ⅳ 3 3 1 1 23、…».
Answers the recognition cannot read (only underlined, «正解：I») can be given by a person in content-src/jlpt/key_fixes.json.
Textbooks: a lesson's answers in the answer pages (別冊) under the lesson's label (第1週 / 1課 / 1章 2課) become its test.
"""
import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BOOKS = ROOT / 'backend' / 'data' / 'books'
FROZEN = {'my-63112254'}  # JLPT N3 2018: the owner asked to leave it exactly as it is
FIXES = ROOT / 'content-src' / 'jlpt' / 'key_fixes.json'  # answers read by a person where the recognition cannot

# JLPT N3 (since 2020): (part, [(問題, questions, options)], numbering goes on through the part / starts again per 問題)
TEMPLATES = {
    'N3': [
        ('vocab', [(1, 8, 4), (2, 6, 4), (3, 11, 4), (4, 5, 4), (5, 5, 4)], True),
        ('grammar', [(1, 13, 4), (2, 5, 4), (3, 5, 4), (4, 4, 4), (5, 6, 4), (6, 4, 4), (7, 2, 4)], True),
        ('listening', [(1, 6, 4), (2, 6, 4), (3, 3, 4), (4, 4, 3), (5, 9, 3)], False),
    ],
}
ROMAN = {'Ⅰ': 1, 'Ⅱ': 2, 'Ⅲ': 3, 'Ⅳ': 4, 'Ⅴ': 5, 'Ⅵ': 6, 'Ⅶ': 7, 'I': 1, 'II': 2, 'III': 3, 'IV': 4, 'V': 5, 'VI': 6, 'VII': 7}
Z2H = str.maketrans('０１２３４５６７８９', '0123456789')


def pages_lines(d: Path) -> list[list[list]]:
    """Recognised lines of every page: [x, y, w, h, text] (from the OCR, or one line per text line of a text PDF)."""
    if (d / 'ocr.json').is_file():
        return json.loads((d / 'ocr.json').read_text(encoding='utf-8'))['pages']
    text = json.loads((d / 'text.json').read_text(encoding='utf-8')) if (d / 'text.json').is_file() else []
    return [[[0, i * 20, 100, 18, s] for i, s in enumerate(p.split('\n'))] for p in text]


def flat(lines: list) -> str:
    """The page as text in reading order: lines whose middles are within half a line height form one row."""
    rows: list[list] = []
    for l in sorted(lines, key=lambda l: l[1] + l[3] / 2):
        mid = l[1] + l[3] / 2
        if rows and abs(rows[-1][0] - mid) < max(6, min(l[3], rows[-1][1]) * 0.5):
            rows[-1][2].append(l)
        else:
            rows.append([mid, l[3], [l]])
    return ' '.join(' '.join(x[4] for x in sorted(r[2], key=lambda x: x[0])) for r in rows).translate(Z2H)


PART_RE = [('listening', r'聴解|听解|ちょうかい'), ('grammar', r'文法|読解|读解|どっかい'), ('vocab', r'文字|語彙|词汇|もじ|ごい')]


def part_of(text: str) -> str | None:
    hits = [(m.start(), part) for part, rx in PART_RE for m in [re.search(rx, text)] if m]
    return min(hits)[1] if hits else None


def grid(lines: list) -> list[tuple[int, int, int]]:
    """A table of answers: rows of question numbers, each with a row of answers (1–4) under it, matched by position.
    (問題, number, answer); 問題 from a «問題N» label beside the rows (0 when there is none)."""
    nums = [l for l in lines if re.fullmatch(r'\d{1,2}', l[4].translate(Z2H).strip())]
    labels = [(l[1] + l[3] / 2, int(m[1].translate(Z2H))) for l in lines for m in [re.search(r'問題\s*([0-9０-９])', l[4])] if m]
    rows: list[list] = []
    for l in sorted(nums, key=lambda l: l[1]):
        if rows and abs(rows[-1][0][1] - l[1]) < l[3] * 0.6:
            rows[-1].append(l)
        else:
            rows.append([l])
    out = []
    for upper, lower in zip(rows, rows[1:]):
        qs, ans = sorted(upper, key=lambda l: l[0]), sorted(lower, key=lambda l: l[0])
        qv = [int(l[4].translate(Z2H)) for l in qs]
        av = [int(l[4].translate(Z2H)) for l in ans]
        if len(qv) < 2 or not av or max(av) > 4 or min(av) < 1 or lower[0][1] - upper[0][1] > upper[0][3] * 3:
            continue
        # the numbers go up by one from column to column; one or two misread («9» read as «6») are tolerated
        # the width of a column: the usual gap between neighbouring numbers (a number not recognised leaves a double gap)
        gaps = sorted((qs[i + 1][0] - qs[i][0]) / max(1, abs(qv[i + 1] - qv[i])) for i in range(len(qs) - 1))
        step = gaps[len(gaps) // 2] or 120
        q0 = qv[0]
        # a row of question numbers: distinct, nearly consecutive values (in any order, one or two misread)
        if len(set(qv)) < len(qv) * 0.75 or max(qv) - min(qv) > len(qv) + 2:
            continue
        top, bottom = upper[0][1] - upper[0][3], lower[0][1] + lower[0][3] * 2
        mondai = next((n for y, n in labels if top <= y <= bottom), 0)
        lo, n = min(qv), len(qv)
        for a in ans:  # each answer belongs to the number standing in its column
            col = min(range(len(qs)), key=lambda i: abs(qs[i][0] - a[0]))
            v = qv[col] if abs(qs[col][0] - a[0]) < step * 0.4 else -1  # no number above it (not recognised)
            if v < 0 or qv.count(v) > 1 or not lo <= v < lo + n + 1:  # a missing / misread number: count it from the column
                v = q0 + round((a[0] - qs[0][0]) / step)
            out.append((mondai, v, int(a[4].translate(Z2H))))
    return out


def pairs(text: str) -> list[tuple[int, int, int]]:
    """«問題1 题号 1 2 3 4 答案 3 2 1 1»: (問題, number, answer) by position."""
    out, mondai = [], 0
    for m in re.finditer(r'問題\s*(\d)|(?:题号|題号|番号)\s*((?:\d{1,2}\s+)+)(?:答案|正解|答え)\s*((?:[1-4ε]\s*)+)', text):
        if m[1]:
            mondai = int(m[1])
            continue
        q, a = [int(x) for x in m[2].split()], m[3].split()
        out += [(mondai, qq, int(aa)) for qq, aa in zip(q, a) if aa.isdigit()]
    return out


def inline(text: str) -> list[tuple[int, int, int]]:
    """«12 正解：3», «1番正解：2», «2 番 … 正解：２»: (問題, number, answer) in reading order."""
    out, mondai = [], 0
    # the recognition reads 1 as I / l / |: «1I 正解：2» = 11, «I番 正解：4» = 1番, «正解：I» = 1
    text = re.sub(r'(?<=\d)[Il|]|[Il|](?=\d)|(?<![A-Za-z])[Il|Ⅰ](?=\s*番)', '1', text)
    text = re.sub(r'(正解\s*[：:]\s*)[Il|](?![A-Za-z])', r'\g<1>1', text)
    text = re.sub(r'(問題\s*\d\s+)(番\s*正解)', r'\g<1>1 \2', text)  # «問題2 番正解：3»: the 1 not recognised
    for m in re.finditer(r'問題\s*(\d)|(\d{1,2})\s*[.．]?\s*番?\s*正解\s*[：:]\s*([1-4])|(\d{1,2})\s*番(?![地線目号組])(?:(?!正解|\d{1,2}\s*番).){0,500}?正解\s*[：:]\s*([1-4])', text):
        if m[1]:
            mondai = int(m[1])
        elif m[2]:
            out.append((mondai, int(m[2]), int(m[3])))
        elif m[4]:
            out.append((mondai, int(m[4]), int(m[5])))
    return out


def sequences(text: str) -> list[tuple[int, list[int], int | None]]:
    """«問題Ⅲ 1 4 3 4 2 2 … 15、…» — the answers of a 問題 in order, and the number of its first question when the
    explanations after them begin with it («15、クイズの答えが…»)."""
    out = []
    for m in re.finditer(r'問題\s*([ⅠⅡⅢⅣⅤⅥⅦ]|VII|VI|IV|V|III|II|I|\d)\s*((?:[1-4]\s+){2,})(?:(\d{1,2})\s*[、,，.．])?', text):
        out.append((ROMAN.get(m[1]) or int(m[1]), [int(x) for x in m[2].split()], int(m[3]) if m[3] else None))
    return out


def exam_tests(book: dict, d: Path) -> dict[str, list[dict]]:
    tpl = TEMPLATES.get(book.get('level') or '')
    units = {u['id']: u for g in book['groups'] for u in g['units']}
    if not tpl or not all(k in units for k in ('U01', 'U02', 'U03')):
        return {}
    pages = pages_lines(d)
    part_by_unit = {'U01': 'vocab', 'U02': 'grammar', 'U03': 'listening'}

    def page_part(pn: int) -> str | None:
        for uid, part in part_by_unit.items():
            if units[uid]['pages'][0] <= pn <= units[uid]['pages'][1]:
                return part
        return None

    # every answer found, with how sure the way of finding it is: {part: {(問題 or 0, number): (rank, answer)}}
    found: dict[str, dict[tuple[int, int], tuple[int, int]]] = {p: {} for p in part_by_unit.values()}

    seen: dict[str, list[tuple[int, int]]] = {p: [] for p in part_by_unit.values()}  # (問題, number) as the key prints them
    ranges: dict[str, dict[int, tuple[int, int]]] = {p: {} for p in part_by_unit.values()}  # 問題 → (first, last)

    def add(part, mondai, q, a, rank):
        key = (0, q) if part != 'listening' else (mondai, q)
        if part in seen and mondai:
            seen[part].append((mondai, q))
        if part in found and (key not in found[part] or found[part][key][0] > rank):
            found[part][key] = (rank, a)

    # the text of every part, page after page (a 問題 goes on over pages); answer pages split at their titles
    texts: dict[str, list[str]] = {p: [] for p in found}
    lang: list[str] = []  # the language parts in reading order (文字・語彙 then 文法・読解: numbering starts again at 1)
    key_seqs: list[tuple[int, list[int], int | None]] = []  # «問題Ⅲ 1 4 3 …» of the answer pages, in their order
    part = None
    for pn, lines in enumerate(pages, 1):
        text = flat(lines)
        before = part
        in_part = page_part(pn)
        head = part_of(text[:200]) or ('vocab' if not in_part and re.search(r'言語知識|げんごちしき', text[:200]) else None)
        if in_part and not head:
            part = in_part
        elif head:
            part = head
        table = grid(lines) if head else []
        for mondai, q, a in table:  # a table: its columns are surer than the reading order of «题号 … 答案 …»
            add(head, mondai, q, a, 0 if re.search(r'题号|題号|番号', text) else 2)
        if not in_part and not table:  # «問題Ⅲ 1 4 3 …» — not on a table page (its digits would look the same)
            key_seqs += sequences(text)
        cur = part
        for k, piece in enumerate(re.split(r'(?=聴解\s*問題|听解|聴解\s*$|文法\s*問題|読解\s*問題)', text)):
            # the text before the first title of a page goes on with the part of the page before («36 正解：2 … 聴解»)
            cur = part_of(piece[:12]) or (before if k == 0 and before and in_part in (None, before) and not part_of(piece) else cur)
            if cur:
                texts[cur].append(piece)
                if cur != 'listening':  # «問題3 … (19)から(22)の中に…»: the questions of a 問題 as the booklet prints them
                    for r in re.finditer(r'問題\s*(\d)[^問]{0,80}?[（(]\s*(\d{1,2})\s*[)）]\s*から\s*[（(]\s*(\d{1,2})\s*[)）]', piece.translate(Z2H)):
                        if 5 <= int(r[2]) < int(r[3]):  # (1)から(4) are passages, not questions
                            ranges[cur][int(r[1])] = (int(r[2]), int(r[3]))
                if cur != 'listening':
                    lang.append(piece)
        part = cur
    for p2, chunks in texts.items():
        whole = ' '.join(chunks)
        for mondai, q, a in pairs(whole):
            add(p2, mondai, q, a, 1)
        if p2 == 'listening':
            for mondai, q, a in inline(whole):
                add(p2, mondai, q, a, 3)
    # one by one in the language parts: when the numbers start again (… 34, 35, 1, 2 …) 文法・読解 has begun
    cur, last = 'vocab', 0
    for mondai, q, a in inline(' '.join(lang)):
        if cur == 'vocab' and q <= 3 and last >= 25:
            cur = 'grammar'
        last = q
        add(cur, mondai, q, a, 3)
    # the answer pages' sequences: the first run of 問題 numbers going up is 文字・語彙, the next 文法・読解
    seq_found: dict[str, list[tuple[int, list[int]]]] = {'vocab': [], 'grammar': [], 'listening': []}
    run, last = 0, 0
    for mondai, ans, first in key_seqs:
        if mondai <= last:
            run += 1
        last = mondai
        part = ['vocab', 'grammar', 'listening'][min(run, 2)]
        seq_found[part].append((mondai, ans))
        if first and part != 'listening':  # where the 問題 begins and how many answers it has: its questions
            ranges[part].setdefault(mondai, (first, first + len(ans) - 1))

    tests = {}
    for (part, blocks, through), uid in zip(tpl, ['U01', 'U02', 'U03']):
        if through:
            blocks = book_layout(blocks, seen[part], ranges[part])
        out, start, seqs = [], 1, list(seq_found.get(part, []))
        for mondai, cnt, opts in blocks:
            nums = list(range(start, start + cnt)) if through else list(range(1, cnt + 1))
            answers = [(found[part].get((0, n) if through else (mondai, n)) or (9, None))[1] for n in nums]
            if not all(answers):
                seq = next((x for x in seqs if x[0] == mondai and len(x[1]) >= cnt), None)
                if seq:
                    answers = seq[1][:cnt]
                    seqs.remove(seq)
            # all the answers of the 問題, or most of them (a key line the recognition missed: that question is self-check)
            valid = [bool(a and 1 <= a <= opts) for a in answers]
            ok = sum(valid) >= max(1, len(nums) * 0.6) and all(v or a is None for v, a in zip(valid, answers))
            items = []
            for n, a, v in zip(nums, answers, valid):
                it = {'n': n, 'opts': opts, 'a': a if ok and v else None}
                if part == 'listening':
                    it['track'] = f'{mondai:02d}-{n:02d}'
                items.append(it)
            block = {'title': f'問題{mondai}', 'items': items}
            if part == 'listening':
                block['track'] = f'{mondai:02d}-00'  # the instructions and the example of the 問題
            out.append(block)
            if through:
                start += cnt
        tests[uid] = out
    return tests


def book_layout(blocks: list[tuple[int, int, int]], seen: list[tuple[int, int]],
                ranges: dict[int, tuple[int, int]] | None = None) -> list[tuple[int, int, int]]:
    """How many questions each 問題 has in this book. A test of another year may differ from the usual JLPT form
    (2020–2023: 文法 問題3 has 4 questions, not 5, and everything after it moves by one): the book's numbering is kept,
    so the answers stay with their questions. A 問題 begins at the first number printed under its title in the answer
    pages (after the 問題 before it), or where the booklet says («(19)から(22)»); a 問題 not found there gets the
    usual number of questions only when the numbers around it agree. Otherwise the usual form is kept."""
    ranges = ranges or {}
    order = [m for m, _c, _o in blocks]
    usual = {m: c for m, c, _o in blocks}
    starts: dict[int, int | None] = {order[0]: 1}
    for prev, mondai in zip(order, order[1:]):
        p = starts[prev]
        if mondai in ranges and (p is None or ranges[mondai][0] > p):
            starts[mondai] = ranges[mondai][0]
        elif prev in ranges and p is not None and ranges[prev][1] >= p:
            starts[mondai] = ranges[prev][1] + 1
        else:
            later = [q for m, q in seen if m == mondai and p is not None and q > p]
            starts[mondai] = min(later) if later else None
    # the 問題 not found: between two found ones only when the usual numbers fit exactly; at the end the usual numbers
    known = [i for i, m in enumerate(order) if starts[m] is not None]
    for a, b in zip(known, known[1:]):
        if b - a > 1:
            if starts[order[a]] + sum(usual[m] for m in order[a:b]) != starts[order[b]]:
                return blocks
            for i in range(a + 1, b):
                starts[order[i]] = starts[order[i - 1]] + usual[order[i - 1]]
    for i in range(known[-1] + 1, len(order)):
        starts[order[i]] = starts[order[i - 1]] + usual[order[i - 1]]
    last = order[-1]
    end = ranges[last][1] if last in ranges else max([q for m, q in seen if m == last and q >= starts[last]], default=0)
    if end < starts[last]:  # the last 問題 not seen in the key: its usual number of questions
        end = starts[last] + usual[last] - 1
    out = []
    for i, (mondai, cnt, opts) in enumerate(blocks):
        n = (starts[order[i + 1]] if i + 1 < len(order) else end + 1) - starts[mondai]
        if n < 1 or abs(n - cnt) > 2:
            return blocks
        out.append((mondai, n, opts))
    return out


def columns(lines: list) -> list[list]:
    """A page printed in two columns (two weeks side by side): its left and right halves, each read on its own."""
    if not lines:
        return []
    width = max(l[0] + l[2] for l in lines)
    mid = width / 2
    left = [l for l in lines if l[0] + l[2] / 2 < mid]
    right = [l for l in lines if l[0] + l[2] / 2 >= mid]
    wide = sum(1 for l in lines if l[2] > width * 0.6)
    return [lines] if wide > 3 or len(left) < 5 or len(right) < 5 else [left, right]


def numbered_answers(text: str, opts: int = 4) -> list[tuple[int, int]]:
    """«1 2 2 1 3 2 4 4 5 3 …» = question 1 → 2, 2 → 1, 3 → 2 …: pairs read in the order of the numbers (an unreadable
    pair is skipped, a number never goes back)."""
    toks = re.findall(r'\d{1,3}', text.translate(Z2H))
    out, expect, i = [], 1, 0
    while i < len(toks) - 1:
        q, a = int(toks[i]), toks[i + 1]
        if expect <= q <= expect + 2 and a.isdigit() and 1 <= int(a) <= opts:
            out.append((q, int(a)))
            expect = q + 1
            i += 2
        else:
            i += 1
    return out


def week_tests(book: dict, d: Path) -> dict[str, list[dict]]:
    """総まとめ: «7日目 実戦問題» of every week, with the answers of «第N週 実戦問題» in the answer pages."""
    weeks = {}
    for g in book['groups']:
        m = re.match(r'第\s*(\d+)\s*週', g.get('title') or '')
        if m:
            u = next((u for u in g['units'] if u['label'] == '7日目'), None)
            if u:
                weeks[int(m[1])] = u
    key = [u for g in book['groups'] for u in g['units'] if u['id'] == 'KEY']
    if not weeks or not key:
        return {}
    pages = pages_lines(d)
    found: dict[int, dict[int, int]] = {}
    for pn in range(key[0]['pages'][0], key[0]['pages'][1] + 1):
        for col in columns(pages[pn - 1] if pn - 1 < len(pages) else []):
            text = flat(col)
            parts = re.split(r'第\s*(\d)\s*週', text)
            for w, chunk in zip(parts[1::2], parts[2::2]):
                if '実戦' not in chunk[:30] and '問題' not in chunk[:60]:
                    continue
                for q, a in numbered_answers(re.sub(r'\(p\.\s*\d+\)|（p\.\s*\d+）|p\.\s*\d+', ' ', chunk)):
                    found.setdefault(int(w), {}).setdefault(q, a)
    tests = {}
    for w, u in weeks.items():
        text = ' '.join(flat(pages[p - 1]) for p in range(u['pages'][0], u['pages'][1] + 1) if p - 1 < len(pages))
        blocks = numbered_blocks(text)
        if not blocks:
            continue
        ans = found.get(w, {})
        qs = [it['n'] for bl in blocks for it in bl['items']]
        # the key is trusted only when nearly every question of the test has its answer (else: self-check)
        sure = sum(1 for q in qs if q in ans) >= len(qs) * 0.9
        for bl in blocks:
            bl['page'] = u['pages'][0]
            for it in bl['items']:
                it['a'] = ans.get(it['n']) if sure else None
        tests[u['id']] = blocks
    return tests


def numbered_blocks(text: str, opts: int = 4) -> list[dict]:
    """The 問題 of a test page and its questions, from the printed numbers: «問題1 … 1私は（ ）… 2 … 問題2 … 11人を…».
    Question numbers are the ones that go on 1, 2, 3 … (option numbers 1・2・3・4 and page numbers are left out)."""
    text = text.translate(Z2H)
    text = re.sub(r'1\s*・\s*2\s*・\s*3\s*(・\s*4)?', ' ', text)  # «1・2・3・4から一つ選びなさい»
    marks = [(m.start(), int(m[1])) for m in re.finditer(r'問題\s*(\d)', text)]
    nums, expect = [], 1
    for m in re.finditer(r'(?<![\d.])(\d{1,2})(?![\d])', text):
        q = int(m[1])
        if q == expect:  # the next question (an option 1–4 right after it is skipped: it is not expect+1 … unless it is)
            after = text[m.end():m.end() + 2]
            if not re.match(r'\s*[・、.]', after):
                nums.append((m.start(), q))
                expect += 1
    if len(nums) < 3:
        return []
    blocks = []
    for i, (pos, n) in enumerate(marks):
        end = marks[i + 1][0] if i + 1 < len(marks) else len(text) + 1
        items = [{'n': q, 'opts': opts, 'a': None} for p, q in nums if pos <= p < end]
        if items and (not blocks or items[0]['n'] > blocks[-1]['items'][-1]['n']):
            blocks.append({'title': f'問題{n}', 'items': items})
    first = [q for p, q in nums if not marks or p < marks[0][0]]
    if first:
        blocks.insert(0, {'title': '問題', 'items': [{'n': q, 'opts': opts, 'a': None} for q in first]})
    return blocks


def run(book_id: str, save: bool):
    if book_id in FROZEN:
        print(f'{book_id}: left as it is (frozen)')
        return
    d = BOOKS / book_id
    book = json.loads((d / 'book.json').read_text(encoding='utf-8'))
    tests = exam_tests(book, d) if book.get('category') == 'exam' else week_tests(book, d)
    fixes = json.loads(FIXES.read_text(encoding='utf-8')).get(book.get('title') or '', {}) if FIXES.is_file() else {}
    for uid, blocks in tests.items():
        for b in blocks:
            for it in b['items']:
                a = fixes.get(uid, {}).get(b['title'], {}).get(str(it['n']))
                if a and not it['a']:
                    it['a'] = a
    total = sum(len(b['items']) for bl in tests.values() for b in bl)
    keyed = sum(1 for bl in tests.values() for b in bl for it in b['items'] if it['a'])
    for uid, blocks in tests.items():
        print(f'  {uid}: ' + '  '.join(f"{b['title']}[{''.join(str(it['a'] or '·') for it in b['items'])}]" for b in blocks))
    print(f'{book_id} «{book.get("title")}»: {total} questions, answers for {keyed}')
    if save and tests:
        for g in book['groups']:
            for u in g['units']:
                if u['id'] in tests:
                    u['test'] = tests[u['id']]
        (d / 'book.json').write_text(json.dumps(book, ensure_ascii=False), encoding='utf-8')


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
