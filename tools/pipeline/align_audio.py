import json, math, re, sys
r = json.load(open('silences.json')); c = json.load(open('cards.json'))
ents = {'N3': json.load(open('n3_entries.json')), 'N2': json.load(open('n2_entries.json'))}
KANA = re.compile(r'[぀-ヿ一-鿿A-Za-z0-9]')

def segments(tr):
    segs, last = [], 0
    for s, e in tr['sil']:
        if s - last > 0.05: segs.append((last, s))
        last = e
    if tr['dur'] - last > 0.05: segs.append((last, tr['dur']))
    return segs

def plen(x, lv):
    w = len(KANA.findall(re.sub(r'（.*?）', '', x['reading']))) or 1
    oc = ents[lv].get(str(x['num']), {}).get('ex', '')
    e = len(KANA.findall(x['ex'])) or 10
    if '②' in oc and '②' not in x['ex']: e *= 2.1
    return w, e

RW, RE = 5.6, 4.8
def bpen(g): return 6 * max(0.0, 1.15 - g) ** 2          # unit boundary should be a long pause
def ipen(gs): return sum(2 * max(0.0, g - 0.75) ** 2 for g in gs)  # long pauses inside a unit are suspicious

def align(sg, cards, lv):
    n, m = len(cards), len(sg)
    gap = [0.0] + [sg[i][0] - sg[i - 1][1] for i in range(1, m)]
    INF = float('inf')
    dp = [[INF] * (m + 1) for _ in range(n + 1)]; bk = [[None] * (m + 1) for _ in range(n + 1)]
    dp[0][0] = 0.0
    for k in range(n):
        w, e = plen(cards[k], lv)
        pw, pe = w / RW + 0.25, e / RE + 0.3
        for i in range(m):
            if dp[k][i] == INF: continue
            b0 = bpen(gap[i]) if i > 0 else 0
            for j in range(i + 1, min(m, i + 3) + 1):            # word = segs i..j-1
                if j >= m: break
                dw = sg[j - 1][1] - sg[i][0]
                cw = math.log(dw / pw) ** 2 + ipen(gap[i + 1:j]) + bpen(gap[j])
                for l in range(j + 1, min(m, j + 12) + 1):      # example = segs j..l-1
                    de = sg[l - 1][1] - sg[j][0]
                    cost = dp[k][i] + b0 + cw + 0.5 * math.log(de / pe) ** 2 + 0.5 * ipen(gap[j + 1:l])
                    if cost < dp[k + 1][l]:
                        dp[k + 1][l] = cost; bk[k + 1][l] = (i, j)
    if dp[n][m] == INF: return None, INF
    out, l = [], m
    for k in range(n, 0, -1):
        i, j = bk[k][l]
        out.append(((sg[i][0], sg[j - 1][1]), (sg[j][0], sg[l - 1][1])))
        l = i
    return out[::-1], dp[n][m] / n

res, worst = {}, []
for lv in ['N3', 'N2']:
    groups, prev = [], None
    for x in c[lv]:
        k = (x['sec'], x['sec_title'])
        if k != prev: groups.append([]); prev = k
        groups[-1].append(x)
    for t, (tr, g) in enumerate(zip(r[lv], groups)):
        out, cost = align(segments(tr), g, lv)
        if out is None: print('FAIL', lv, t + 1, file=sys.stderr); continue
        worst.append((round(cost, 3), lv, t + 1))
        for x, (wseg, eseg) in zip(g, out):
            res.setdefault(lv, {})[x['num']] = {'track': tr['file'], 'w': wseg, 'e': eseg}
json.dump(res, open('audio_map.json', 'w'))
worst.sort(reverse=True); print(worst[:12], file=sys.stderr)
print({lv: len(v) for lv, v in res.items()}, file=sys.stderr)
