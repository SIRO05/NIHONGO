"""Pull the book's English gloss and English example translation for every entry from raw OCR boxes."""
import json, re, sys

ocrfile, first_page, out = sys.argv[1], int(sys.argv[2]), sys.argv[3]
ocr = json.load(open(ocrfile))
WORDS = set(w.strip().lower() for w in open('/usr/share/dict/words') if w.strip().isalpha())
WORDS |= {'someone', 'something', 'one', "one's", 'etc', 'oneself', 'e.g', 'n3', 'n2', 'pc', 'tv', 'sns', 'atm', 'gw', 'ok'}
CJK = re.compile(r'[぀-ヿ一-鿿！-～]')
VIET = re.compile(r'[ăâđêôơưàáạảãèéẹẻẽìíịỉĩòóọỏõùúụủũỳýỵỷỹằắặẳẵầấậẩẫềếệểễồốộổỗờớợởỡừứựửữĂÂĐÊÔƠƯ]')


def english_part(text):
    """Return the English portion of a line, or None if the line is not English."""
    part = re.split(r'\s/\s|/\s*(?=[぀-ヿ一-鿿])|(?=[一-鿿])', text)[0].strip(' /')
    if not part or VIET.search(part):
        return None
    toks = re.findall(r"[A-Za-z']+", part)
    if not toks:
        return None
    ok = sum(1 for t in toks if t.lower().strip("'") in WORDS or t.lower().rstrip("'s") in WORDS)
    if ok / len(toks) < 0.75:
        return None
    return part


def h(b): return b[3] - b[1]


res = {}
for p in sorted(map(int, ocr)):
    if p < first_page:
        continue
    boxes = ocr[str(p)]
    nums = sorted([b for b in boxes if re.fullmatch(r'\d{1,4}', b[4].strip()) and 60 < b[1] < 1600 and 150 <= b[0] <= 245],
                  key=lambda b: b[1])
    for k, nb in enumerate(nums):
        x0, y0 = nb[0], nb[1]
        y_end = nums[k + 1][1] - 8 if k + 1 < len(nums) else 1650
        region = [b for b in boxes if y0 - 12 < b[1] < y_end]
        left = sorted((b for b in region if x0 + 25 < b[0] < x0 + 290 and b[1] > y0 + 45), key=lambda b: (round(b[1] / 8), b[0]))
        right = sorted((b for b in region if x0 + 290 <= b[0] < 1150), key=lambda b: (round(b[1] / 8), b[0]))
        gloss = []
        for b in left:
            t = b[4].strip()
            if CJK.fullmatch(t) or t in ('名', '動', '副', '形'):
                continue
            e = english_part(t)
            if e is None:
                if gloss: break
                continue
            gloss.append(e)
            if e != t.strip(' /'):  # line had other languages after the English
                break
        sent = []
        for b in right:
            t = b[4].strip()
            if CJK.search(t) and not re.search(r'[A-Za-z]{3}', t):
                if sent: break
                continue
            e = english_part(t)
            if e is None:
                if sent: break
                continue
            sent.append(e)
            if e != t.strip(' /'):
                break
        g = re.sub(r'\s+', ' ', ' '.join(gloss)).strip(' ,/')
        s = re.sub(r'\s+', ' ', ' '.join(sent)).strip()
        res.setdefault(int(nb[4]), []).append({'page': p, 'en': g, 'ex_en': s})

json.dump(res, open(out, 'w'), ensure_ascii=False, indent=0)
print(len(res))
