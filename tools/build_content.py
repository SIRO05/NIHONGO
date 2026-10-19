"""PRIVATE — DO NOT PUBLISH. Old vocabulary build from the paid books N3 Tango 2000 / N2 Tango 2500.

The public site uses the free vocabulary instead: python3 tools/build_vocab.py (JMdict + Tatoeba).
This script is kept only for your own study with books you own. Its output (words, examples and audio from the
books) is copyrighted: never show a site built with it to other people. Run it through build_vocab.py:

    python3 tools/build_vocab.py --private-tango --n3-cd "../books/tango/N3 Tango 2000/N3 Tango 2000_CD" --n2-cd "../books/tango/N2 Tango 2500/N2 Tango 2500_CD"

and go back to the free vocabulary with:  python3 tools/build_vocab.py
"""
import argparse
import json
import os
import re
import shutil
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'content-src'
OUT = ROOT / 'frontend' / 'public' / 'content'
LEVELS = ('N3', 'N2')


def load_tsv(path, ncols):
    rows = {}
    for line in open(path, encoding='utf-8'):
        if not line.strip():
            continue
        parts = line.rstrip('\n').split('\t')
        assert len(parts) == ncols, (path, parts)
        rows[parts[0] if ncols == 3 else (parts[0], parts[1])] = parts
    return rows


def build_words():
    cards = json.load(open(SRC / 'cards.json', encoding='utf-8'))
    en = json.load(open(SRC / 'en_clean.json', encoding='utf-8'))
    en_fix = load_tsv(SRC / 'en_fix.tsv', 4)
    ru = json.load(open(SRC / 'ru_existing.json', encoding='utf-8'))
    ru_new = {'N3': load_tsv(SRC / 'ru_new_n3.tsv', 3), 'N2': load_tsv(SRC / 'ru_new_n2.tsv', 3)}
    meta = json.load(open(SRC / 'meta_titles.json', encoding='utf-8'))
    cfg = json.load(open(SRC / 'sections_cfg.json', encoding='utf-8'))

    levels, words = [], {}
    for lv in LEVELS:
        m, starts = meta[lv], cfg[lv]['starts']
        chapters = []
        for ci, ch in enumerate(m['chapters']):
            chapters.append({'n': ci + 1, 'title': ch, 'sections': []})
        sec_index = {}
        for si, st in enumerate(starts):
            ja, ru_t, uz_t = m['sections'][si]
            assert ja == st[1], (lv, ja, st[1])
            sec = {'n': st[2], 'key': f'{lv}-{si // 5 + 1}-{st[2]}', 'title': {'ja': ja, 'en': st[3], 'ru': ru_t, 'uz': uz_t},
                   'track': si + 1, 'words': []}
            chapters[si // 5]['sections'].append(sec)
            sec_index[(st[2], ja)] = (si // 5 + 1, sec)

        out = []
        for x in cards[lv]:
            num = x['num']; k = str(num)
            ch_n, sec = sec_index[(x['sec'], x['sec_title'])]
            e = en[lv][k]
            g_en, ex_en = (en_fix[(lv, k)][2], en_fix[(lv, k)][3]) if (lv, k) in en_fix else (e['en'], e['ex_en'])
            if k in ru[lv]:
                g_ru, ex_ru = ru[lv][k]['ru'], ru[lv][k]['ex_ru']
            else:
                g_ru, ex_ru = ru_new[lv][k][1], ru_new[lv][k][2]
            wid = f'{lv}-{num:04d}'
            out.append({
                'id': wid, 'level': lv, 'num': num, 'chapter': ch_n, 'section': sec['n'], 'sectionKey': sec['key'],
                'word': x['front'], 'reading': x['reading'],
                'hasKanji': bool(re.search(r'[一-鿿]', x['front'])),
                'tr': {'en': g_en, 'ru': g_ru, 'uz': x['uz']},
                'ex': {'ja': x['ex'], 'en': ex_en, 'ru': ex_ru, 'uz': x['exuz']},
                'audio': {'word': f'audio/{lv}/{num:04d}_w.mp3', 'example': f'audio/{lv}/{num:04d}_e.mp3'},
            })
            sec['words'].append(wid)
        for ch in chapters:
            for s in ch['sections']:
                s['count'] = len(s['words'])
                s['range'] = [int(s['words'][0][-4:]), int(s['words'][-1][-4:])]
                del s['words']
        levels.append({'id': lv, 'book': m['book'], 'count': len(out), 'chapters': chapters})
        words[lv] = out
    return levels, words


def cut_audio(n3_cd, n2_cd, jobs=os.cpu_count()):
    amap = json.load(open(SRC / 'audio_map.json', encoding='utf-8'))
    cds = {'N3': Path(n3_cd), 'N2': Path(n2_cd)}
    tasks = []
    for lv, d in amap.items():
        (OUT / 'audio' / lv).mkdir(parents=True, exist_ok=True)
        for num, v in d.items():
            src = cds[lv] / Path(v['track']).name
            for kind in ('w', 'e'):
                s, e = v[kind]
                dst = OUT / 'audio' / lv / f'{int(num):04d}_{kind}.mp3'
                tasks.append((src, max(0.0, s - 0.08), e + 0.15, dst))

    def run(t):
        src, s, e, dst = t
        if dst.exists():
            return
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{s:.3f}', '-to', f'{e:.3f}', '-i', str(src), '-map', '0:a',
                        '-ac', '1', '-ar', '24000', '-c:a', 'libmp3lame', '-b:a', '48k', str(dst)], check=True)

    with ThreadPoolExecutor(jobs) as ex:
        list(ex.map(run, tasks))
    return len(tasks)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--n3-cd', help='folder with the N3 Tango 2000 CD mp3 tracks')
    ap.add_argument('--n2-cd', help='folder with the N2 Tango 2500 CD mp3 tracks')
    ap.add_argument('--clean', action='store_true', help='delete previously generated content first')
    args = ap.parse_args()
    if args.clean and OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True, exist_ok=True)
    levels, words = build_words()
    json.dump({'levels': levels}, open(OUT / 'levels.json', 'w', encoding='utf-8'), ensure_ascii=False)
    for lv, ws in words.items():
        json.dump(ws, open(OUT / f'{lv}.json', 'w', encoding='utf-8'), ensure_ascii=False)
    print('words:', {lv: len(w) for lv, w in words.items()})
    if args.n3_cd and args.n2_cd:
        print('audio clips:', cut_audio(args.n3_cd, args.n2_cd))
    else:
        print('audio skipped (pass --n3-cd and --n2-cd to cut clips)')


if __name__ == '__main__':
    main()
