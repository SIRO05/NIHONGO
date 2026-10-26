"""Stroke data for the kanji writing practice: one small file per kanji with its strokes in the right order.

    python3 tools/build_kanjivg.py            # reads ../books/data/kanjivg/kanjivg-*.xml.gz
    python3 tools/build_kanjivg.py --download # first downloads the latest release (3.6 MB) there

Source: KanjiVG (https://kanjivg.tagaini.net), © Ulrich Apel, CC BY-SA 3.0 — download kanjivg-YYYYMMDD.xml.gz from
https://github.com/KanjiVG/kanjivg/releases into ../books/data/kanjivg/. Output: frontend/public/content/kanjivg/<hex>.json
= {"s": ["M54.5,15.79c0,6.07…", …]} — SVG paths in a 109×109 box, stroke 1 first. Only the standard forms of the
CJK kanji (and 々) are kept, not the variant drawings.
"""
import gzip
import json
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = sorted((ROOT.parent / 'books' / 'data' / 'kanjivg').glob('kanjivg-*.xml.gz'))
OUT = ROOT / 'frontend' / 'public' / 'content' / 'kanjivg'


def download():
    api = json.load(urllib.request.urlopen('https://api.github.com/repos/KanjiVG/kanjivg/releases/latest', timeout=30))
    asset = next(a for a in api['assets'] if re.fullmatch(r'kanjivg-\d+\.xml\.gz', a['name']))
    dest = ROOT.parent / 'books' / 'data' / 'kanjivg' / asset['name']
    dest.parent.mkdir(parents=True, exist_ok=True)
    if not dest.is_file():
        print('downloading', asset['name'])
        urllib.request.urlretrieve(asset['browser_download_url'], dest)
    return dest


def main():
    global SRC
    if '--download' in sys.argv:
        SRC = [download()]
    if not SRC:
        raise SystemExit('put kanjivg-YYYYMMDD.xml.gz into ../books/data/kanjivg/ (see the docstring)')
    OUT.mkdir(parents=True, exist_ok=True)
    tree = ET.parse(gzip.open(SRC[-1]))
    n = 0
    for k in tree.getroot():
        m = re.fullmatch(r'kvg:kanji_([0-9a-f]{5})', k.get('id', ''))
        if not m:
            continue  # variant drawings (…-Kaisho) are skipped
        code = int(m[1], 16)
        if not (0x4E00 <= code <= 0x9FFF or 0x3400 <= code <= 0x4DBF or code == 0x3005):
            continue
        # strokes in order: path ids end with -s1, -s2, …
        paths = sorted(((int(re.search(r'-s(\d+)$', p.get('id'))[1]), p.get('d')) for p in k.iter() if p.tag == 'path' and p.get('d')),
                       key=lambda x: x[0])
        if paths:
            (OUT / f'{code:05x}.json').write_text(json.dumps({'s': [d for _, d in paths]}, separators=(',', ':')), encoding='utf-8')
            n += 1
    print(f'{n} kanji → {OUT} ({SRC[-1].name})')


if __name__ == '__main__':
    main()
