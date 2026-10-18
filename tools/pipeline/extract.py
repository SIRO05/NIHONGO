"""Extract every numbered entry (headword, furigana, meaning hints, example, section) from book OCR."""
import sys, json, re

ocrfile, out, first_page = sys.argv[1], sys.argv[2], int(sys.argv[3])
ocr = json.load(open(ocrfile))
JP = re.compile(r'[぀-ヿ一-鿿]')

def h(b): return b[3] - b[1]

entries = {}
section = (None, None)
for p in sorted(map(int, ocr)):
    if p < first_page:
        continue
    boxes = ocr[str(p)]
    # section header on this page
    sec_y = None
    for b in boxes:
        m = re.match(r'^Section\s*(\d*)', b[4].strip())
        if not m or b[1] > 400:
            continue
        num = m.group(1)
        if not num:
            d = [x for x in boxes if re.fullmatch(r'\d{1,2}', x[4].strip()) and 0 < x[0] - b[2] < 120 and abs(x[1] - b[1]) < 40]
            num = d[0][4].strip() if d else '?'
        t = [x for x in boxes if 30 < x[1] - b[1] < 130 and abs(x[0] - b[0]) < 120 and JP.search(x[4]) and h(x) > 25]
        title = min(t, key=lambda x: x[1])[4] if t else '?'
        section = (num, title); sec_y = b[1]
        break
    nums = sorted([b for b in boxes if re.fullmatch(r'\d{1,4}', b[4].strip()) and 60 < b[1] < 1600 and 150 <= b[0] <= 245],
                  key=lambda b: b[1])
    for k, nb in enumerate(nums):
        x0, y0 = nb[0], nb[1]
        y_end = nums[k + 1][1] - 8 if k + 1 < len(nums) else 1650
        cands = [b for b in boxes if x0 + 25 < b[0] < x0 + 130 and -12 < b[1] - y0 < 40 and JP.search(b[4])]
        if not cands:
            continue
        first = min(cands, key=lambda b: abs(b[1] - y0 - 8))
        line = sorted((b for b in boxes if x0 + 25 < b[0] < x0 + 260 and abs(b[1] - first[1]) < 14
                       and abs(h(b) - h(first)) < 12), key=lambda b: b[0])
        hw = ''.join(b[4] for b in line)
        hw_bottom = max(b[3] for b in line)
        hw_right = max(b[2] for b in line)
        furi = sorted((b for b in boxes if x0 + 25 < b[0] < hw_right + 10 and -6 < b[1] - hw_bottom < 22 and h(b) < 22),
                      key=lambda b: b[0])
        left = sorted((b for b in boxes if x0 + 25 < b[0] < x0 + 290 and hw_bottom + 15 < b[1] < y_end
                       and not JP.search(b[4])), key=lambda b: (b[1], b[0]))
        right = sorted((b for b in boxes if b[0] > x0 + 290 and y0 - 12 < b[1] < y_end and b[0] < 1150), key=lambda b: (b[1], b[0]))
        ex = ''.join(b[4] for b in right if JP.search(b[4]) and h(b) > 22 and not re.search(r'[A-Za-z]', b[4]))
        ex_en = ' '.join(b[4] for b in right if re.search(r'[A-Za-z]{3}', b[4]))
        entries.setdefault(int(nb[4]), []).append({
            'page': p, 'hw': hw, 'furi': ''.join(b[4] for b in furi),
            'meaning': ' / '.join(b[4] for b in left)[:200], 'ex': ex, 'ex_en': ex_en[:250],
            'sec': section[0], 'sec_title': section[1]})

# resolve duplicate numbers by page continuity
res = {}
prev = first_page
for n in range(1, max(entries) + 1):
    c = entries.get(n)
    if not c:
        continue
    c = sorted(c, key=lambda e: (e['page'] < prev, abs(e['page'] - prev)))
    res[n] = c[0]; prev = c[0]['page']
json.dump(res, open(out, 'w'), ensure_ascii=False, indent=1)
print('entries', len(res), 'max', max(res), 'missing', [n for n in range(1, max(res) + 1) if n not in res])
secs = []
for n, e in res.items():
    if not secs or secs[-1][1:] != (e['sec'], e['sec_title']):
        secs.append((n, e['sec'], e['sec_title']))
for s in secs:
    print(*s)
