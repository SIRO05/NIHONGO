import json, re, sys
o = json.load(open(sys.argv[1])); first = int(sys.argv[2])
JP = re.compile(r'[぀-ヿ一-鿿]')
starts = []
for p in sorted(map(int, o)):
    if p < first: continue
    bs = o[str(p)]
    t = [b for b in bs if 110 < b[1] < 170 and b[3] - b[1] >= 48 and JP.search(b[4]) and b[0] < 400]
    if not t: continue
    if any(re.fullmatch(r'\d{1,4}', b[4].strip()) and 150 <= b[0] <= 245 and b[1] < 200 for b in bs): continue
    if not any(200 < b[1] < 290 and '/' in b[4] and re.search('[A-Za-z]{3}', b[4]) for b in bs): continue
    sec = [b for b in bs if b[1] < 110 and b[4].startswith('Section')]
    num = None
    if sec:
        m = re.search(r'(\d+)', sec[0][4])
        if m: num = int(m.group(1))
        else:
            d = [b for b in bs if b[1] < 120 and re.fullmatch(r'\d{1,2}', b[4].strip()) and b[0] > sec[0][2] - 5 and b[0] < sec[0][2] + 140]
            if d: num = int(d[0][4])
    starts.append([p, num, t[0][4]])
print(json.dumps(starts, ensure_ascii=False))
