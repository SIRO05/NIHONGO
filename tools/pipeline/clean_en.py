import json, re

WORDS = set(w.strip().lower() for w in open('/usr/share/dict/words') if w.strip().isalpha())
SMALL = {'up', 'out', 'off', 'on', 'in', 'to', 'go', 'one', 'do', 'be', 'get', 'act', 'ask', 'eat', 'see', 'pay', 'cut', 'run', 'put',
         'set', 'sit', 'win', 'buy', 'cry', 'dry', 'fly', 'fry', 'hit', 'lie', 'mix', 'nap', 'rub', 'sew', 'tie', 'wet', 'try', 'use',
         'bad', 'big', 'hot', 'new', 'old', 'raw', 'sad', 'shy', 'odd', 'low', 'top', 'end', 'job', 'age', 'art', 'bag', 'bed', 'box',
         'car', 'day', 'dog', 'ear', 'eye', 'fan', 'fat', 'fee', 'gap', 'gas', 'ink', 'key', 'leg', 'map', 'net', 'oil', 'pen', 'pot',
         'sea', 'sky', 'tax', 'tea', 'toy', 'war', 'way', 'ice', 'pro', 'tip', 'mud', 'arm', 'lip', 'rib', 'hip', 'jaw', 'pet', 'cat',
         'tub', 'sum', 'all', 'any', 'few', 'far', 'not', 'yet', 'now', 'too', 'very', 'so', 'as', 'of', 'at', 'by', 'or', 'and', 'tv',
         'pc', 'sns', 'atm', 'it', 'me', 'us', 'own', 'tie', 'rot', 'dig', 'mow', 'sob', 'hug', 'nod', 'bow', 'bit', 'let', 'add'}


def clean_gloss(g):
    g = g.replace('／', '/').strip(' /,;')
    parts = [p.strip() for p in re.split(r'\s*/\s*', g) if p.strip()]
    seen, uniq = set(), []
    for p in parts:
        if p.lower() not in seen:
            seen.add(p.lower()); uniq.append(p)
    g = ', '.join(uniq)
    toks = g.split()
    while toks:
        t = toks[-1].strip(',.').lower()
        if (len(t) <= 3 and t not in SMALL) or (t not in WORDS and t not in SMALL and not t.endswith("'s")):
            toks.pop()
        else:
            break
    return ' '.join(toks).strip(' ,')


def split_sentences(s):
    return [x for x in re.split(r'(?<=[.?!])\s+(?=[A-Z"①②③])', s) if x]


def clean_ex(en, jp):
    en = en.replace('／', ' ').strip()
    # drop OCR junk before the first real sentence
    while True:
        m = re.match(r'^(\S+)\s+(?=\S)', en)
        if m and (re.search(r'\d', m.group(1)) and not re.match(r'^[①②③]', m.group(1)) and not re.match(r'^\d+[,.]?\d*$', m.group(1))
                  or re.match(r'^[\[\]|\\{}]', m.group(1))):
            en = en[m.end():]
        else:
            break
    en = re.sub(r'^(\d+\s+)?\[\S*\s+', '', en)
    if '②' in en and '②' not in jp:
        en = en.split('②')[0]
    en = re.sub(r'^①\s*', '', en).strip()
    n_jp = max(1, len(re.findall(r'[。？！?!]', jp)))
    sents = split_sentences(en)
    if len(sents) > n_jp:
        en = ' '.join(sents[:n_jp])
    en = re.sub(r'\.(?=[A-Z])', '. ', en)
    return en.strip()


if __name__ == '__main__':
    e = json.load(open('en_merged.json')); c = json.load(open('cards.json'))
    out = {}
    for lv in c:
        out[lv] = {}
        for x in c[lv]:
            v = e[lv][str(x['num'])]
            g, s = clean_gloss(v['en']), clean_ex(v['ex_en'], x['ex'])
            if len(s) < 12: s = ''
            if len(g) < 2: g = ''
            out[lv][str(x['num'])] = {'en': g, 'ex_en': s}
    json.dump(out, open('en_clean.json', 'w'), ensure_ascii=False, indent=0)
    for lv in out:
        miss = [k for k, v in out[lv].items() if not v['en'] or not v['ex_en']]
        print(lv, 'incomplete', len(miss))
