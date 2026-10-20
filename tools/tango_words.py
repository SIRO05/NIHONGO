"""PRIVATE — your own copy only. Word lists of the paid books N3 Tango 2000 / N2 Tango 2500 for the import wizard.

    python3 tools/tango_words.py

Writes "N3 Tango 2000.words.tsv" and "N2 Tango 2500.words.tsv" next to the books in ../books/tango/…/. Then import
the book in the site: Импорт учебника → 📁 the book's folder (PDF + CD + the .tsv) → the lessons and their words
are made from the list. The words, translations and CD timings come from content-src/ (made earlier from your books,
never in git); the file stays on this computer. Format of the list: frontend/src/modules/importer/wordlist.ts.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'content-src'
BOOKS = ROOT.parent / 'books' / 'tango'
FOLDERS = {'N3': 'N3 Tango 2000', 'N2': 'N2 Tango 2500'}
COLUMNS = ['group', 'lesson', 'title', 'lesson_page', 'no', 'page', 'word', 'reading', 'ru', 'uz', 'en',
           'example', 'example_ru', 'example_uz', 'example_en', 'audio', 'word_time', 'example_time']


def uz_latin(s: str) -> str:
    """o'/g' → o‘/g‘, other apostrophes → ’ (the Uzbek Latin alphabet)."""
    s = re.sub(r"([oOgG])['`‘’]", r'\1‘', s)
    return re.sub(r"(?<=\w)['`](?=\w)", '’', s)


def clean(s: str) -> str:
    return re.sub(r'\s+', ' ', s or '').strip()  # a tab or a line break inside a text would break the list


def tsv(path, ncols):
    rows = {}
    for line in open(path, encoding='utf-8'):
        parts = line.rstrip('\n').split('\t')
        if line.strip():
            rows[parts[0] if ncols == 3 else (parts[0], parts[1])] = parts
    return rows


def main():
    need = ['cards.json', 'audio_map.json', 'en_clean.json', 'en_fix.tsv', 'ru_existing.json', 'ru_new_n3.tsv',
            'ru_new_n2.tsv', 'meta_titles.json', 'sections_cfg.json']
    missing = [n for n in need if not (SRC / n).is_file()]
    if missing:
        sys.exit(f'ОШИБКА: нет файлов в {SRC}: {", ".join(missing)}')
    load = lambda n: json.load(open(SRC / n, encoding='utf-8'))  # noqa: E731
    cards, amap, en, meta, cfg, ru = (load(n) for n in ('cards.json', 'audio_map.json', 'en_clean.json', 'meta_titles.json',
                                                         'sections_cfg.json', 'ru_existing.json'))
    en_fix = tsv(SRC / 'en_fix.tsv', 4)
    for lv, folder in FOLDERS.items():
        ru_new = tsv(SRC / f'ru_new_{lv.lower()}.tsv', 3)
        pages = {}
        entries = ROOT / '.work' / f'{lv.lower()}_entries.json'
        if entries.is_file():  # PDF page of each word (from the OCR of the book)
            pages = {k: v['page'] for k, v in json.load(open(entries, encoding='utf-8')).items() if v.get('page')}
        starts, m = cfg[lv]['starts'], meta[lv]
        lesson = {(st[2], st[1]): si for si, st in enumerate(starts)}  # (number in the chapter, title) → lesson
        rows, problems = [], []
        for x in cards[lv]:
            k = str(x['num'])
            si = lesson[(x['sec'], x['sec_title'])]
            page, title, n_in_ch = starts[si][0], starts[si][1], starts[si][2]
            e = en[lv][k]
            g_en, ex_en = (en_fix[(lv, k)][2], en_fix[(lv, k)][3]) if (lv, k) in en_fix else (e['en'], e['ex_en'])
            g_ru, ex_ru = (ru[lv][k]['ru'], ru[lv][k]['ex_ru']) if k in ru[lv] else (ru_new[k][1], ru_new[k][2])
            a = amap[lv][k]
            w_t, e_t = a['w'], a['e']
            row = {
                'group': m['chapters'][si // 5]['ja'], 'lesson': f'{si // 5 + 1}-{n_in_ch}', 'title': title,
                'lesson_page': page, 'no': x['num'], 'page': pages.get(k, ''), 'word': x['front'], 'reading': x['reading'],
                'ru': g_ru, 'uz': uz_latin(x['uz']), 'en': g_en, 'example': x['ex'], 'example_ru': ex_ru,
                'example_uz': uz_latin(x['exuz']), 'example_en': ex_en, 'audio': Path(a['track']).name,
                # a little room before and after, as on the old cards (the CD has pauses there)
                'word_time': f'{max(0, w_t[0] - 0.08):.2f}-{w_t[1] + 0.15:.2f}',
                'example_time': f'{max(0, e_t[0] - 0.08):.2f}-{e_t[1] + 0.15:.2f}',
            }
            if not row['ru'] or not row['uz'] or not row['reading']:
                problems.append(f"{x['num']} {x['front']}: нет перевода или чтения")
            rows.append(row)
        rows.sort(key=lambda r: (int(r['lesson'].split('-')[0]), int(r['lesson'].split('-')[1]), r['no']))
        out = BOOKS / folder / f'{folder}.words.tsv'
        if not out.parent.is_dir():
            sys.exit(f'ОШИБКА: нет папки книги {out.parent}')
        with open(out, 'w', encoding='utf-8') as f:
            f.write('\t'.join(COLUMNS) + '\n')
            for r in rows:
                f.write('\t'.join(clean(str(r[c])) for c in COLUMNS) + '\n')
        lessons = len({r['lesson'] for r in rows})
        print(f'{lv}: {len(rows)} слов, {lessons} уроков, страницы у {sum(1 for r in rows if r["page"])} слов → {out}')
        for p in problems[:20]:
            print('  проверьте:', p)


if __name__ == '__main__':
    main()
