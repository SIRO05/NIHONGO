"""Build the free vocabulary module («Словарь») from open data — safe to show publicly.

    python3 tools/build_vocab.py              # build N5–N1 into frontend/public/content/
    python3 tools/build_vocab.py --download   # first fetch the data files that are missing (internet needed once)
    python3 tools/build_vocab.py --audio      # also download Tatoeba sentence recordings whose license allows reuse

Pure Python standard library (works in Termux). Running it again gives the same result for the same data files.

Sources (all free, attribution required — see ../books/SOURCES.md and the site's Sources page):
  JMdict (EDRDG, CC BY-SA 4.0)            words, readings, EN/RU translations
  JLPT lists by Jonathan Waller (CC BY), with JMdict ids by stephenmk/yomitan-jlpt-vocab (CC BY-SA 4.0)
                                          which words belong to which level (unofficial: official lists do not exist)
  Tatoeba (CC BY 2.0 FR)                  example sentences + RU/EN/UZ translations; jpn_indices = which word is in which
                                          sentence (checked by people); recordings only with a reuse license
  KANJIDIC2 (EDRDG, CC BY-SA 4.0)         kanji readings and meanings → content/kanji.json (kanji cards of imported books)

The old build from the paid books N3/N2 Tango is still here for PRIVATE use (do not publish):
    python3 tools/build_vocab.py --private-tango --n3-cd "..." --n2-cd "..."
"""
import argparse
import bz2
import csv
import gzip
import json
import re
import shutil
import subprocess
import sys
import tarfile
import time
import urllib.request
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'frontend' / 'public' / 'content'
PRIVATE_STASH = ROOT / '.work' / 'private-tango-audio'
DEFAULT_DATA = ROOT.parent / 'books' / 'data'
LEVELS = ('N5', 'N4', 'N3', 'N2', 'N1')  # easiest first: a word listed twice stays in the easier level
SECTION_SIZE = 20  # words per section (sections get 15–25 words)
SECTIONS_PER_CHAPTER = 5
MAX_EXAMPLE_LEN = 40  # characters of the Japanese sentence

JLPT_COMMIT = 'b062d4e38c4bdd0950ae1d4ec55f04b176182e03'  # pinned, so the word list does not change by itself
TATOEBA = 'https://downloads.tatoeba.org/exports'
FILES = {  # path under --data → where --download gets it
    'JMdict.gz': 'http://ftp.edrdg.org/pub/Nihongo/JMdict.gz',
    'kanjidic2.xml.gz': 'http://www.edrdg.org/kanjidic/kanjidic2.xml.gz',
    **{f'jlpt/n{i}.csv': f'https://raw.githubusercontent.com/stephenmk/yomitan-jlpt-vocab/{JLPT_COMMIT}/original_data/n{i}.csv'
       for i in range(1, 6)},
    'tatoeba/jpn_sentences.tsv.bz2': f'{TATOEBA}/per_language/jpn/jpn_sentences.tsv.bz2',
    'tatoeba/jpn_indices.tar.bz2': f'{TATOEBA}/jpn_indices.tar.bz2',
    'tatoeba/jpn-eng_links.tsv.bz2': f'{TATOEBA}/per_language/jpn/jpn-eng_links.tsv.bz2',
    'tatoeba/jpn-rus_links.tsv.bz2': f'{TATOEBA}/per_language/jpn/jpn-rus_links.tsv.bz2',
    'tatoeba/jpn-uzb_links.tsv.bz2': f'{TATOEBA}/per_language/jpn/jpn-uzb_links.tsv.bz2',
    'tatoeba/eng_sentences.tsv.bz2': f'{TATOEBA}/per_language/eng/eng_sentences.tsv.bz2',
    'tatoeba/rus_sentences.tsv.bz2': f'{TATOEBA}/per_language/rus/rus_sentences.tsv.bz2',
    'tatoeba/uzb_sentences.tsv.bz2': f'{TATOEBA}/per_language/uzb/uzb_sentences.tsv.bz2',
    'tatoeba/jpn_sentences_with_audio.tsv.bz2': f'{TATOEBA}/per_language/jpn/jpn_sentences_with_audio.tsv.bz2',
}
AUDIO_URL = 'https://tatoeba.org/audio/download/{}'

GROUPS = [  # chapter kinds, in the order they appear on the level page
    ('noun', {'ja': '名詞', 'en': 'Nouns', 'ru': 'Существительные', 'uz': 'Otlar'}),
    ('verb', {'ja': '動詞', 'en': 'Verbs', 'ru': 'Глаголы', 'uz': 'Fe’llar'}),
    ('adj', {'ja': '形容詞', 'en': 'Adjectives', 'ru': 'Прилагательные', 'uz': 'Sifatlar'}),
    ('adv', {'ja': '副詞', 'en': 'Adverbs', 'ru': 'Наречия', 'uz': 'Ravishlar'}),
    ('other', {'ja': '表現・その他', 'en': 'Expressions & other', 'ru': 'Выражения и другое', 'uz': 'Iboralar va boshqalar'}),
]
T0 = time.time()


def log(msg):
    print(f'[{time.time() - T0:5.0f}s] {msg}', flush=True)


def die(msg):
    print(f'\nОШИБКА / ERROR: {msg}', file=sys.stderr, flush=True)
    sys.exit(1)


def has_kanji(s):
    return bool(re.search(r'[一-鿿々〆ヵヶ]', s))


# ───────────────────────────── data files ─────────────────────────────

def ensure_files(data, download):
    missing = [p for p in FILES if not (data / p).is_file() or (data / p).stat().st_size == 0]
    if missing and not download:
        die('нет файлов данных / missing data files:\n  ' + '\n  '.join(str(data / p) for p in missing)
            + '\nСкачайте их / download them:  python3 tools/build_vocab.py --download')
    for p in missing:
        dst = data / p
        dst.parent.mkdir(parents=True, exist_ok=True)
        log(f'download {FILES[p]}')
        tmp = dst.with_suffix(dst.suffix + '.part')
        try:
            req = urllib.request.Request(FILES[p], headers={'User-Agent': 'nihongo-app build_vocab.py'})
            with urllib.request.urlopen(req, timeout=60) as r, open(tmp, 'wb') as f:
                shutil.copyfileobj(r, f, 1 << 20)
        except OSError as e:
            tmp.unlink(missing_ok=True)
            die(f'не удалось скачать / download failed: {FILES[p]}: {e}')
        tmp.replace(dst)


def tsv(path):
    """Rows of a Tatoeba .tsv.bz2 file."""
    with bz2.open(path, 'rt', encoding='utf-8', newline='') as f:
        for line in f:
            yield line.rstrip('\n').split('\t')


# ───────────────────────────── JLPT word lists ─────────────────────────────

def load_fixes(path):
    """tools/vocab_fixes.tsv — your own corrections: jmdict_seq <TAB> field <TAB> value [<TAB> comment]."""
    fixes = defaultdict(dict)
    if not path.is_file():
        return fixes
    for n, line in enumerate(open(path, encoding='utf-8'), 1):
        if not line.strip() or line.startswith('#'):
            continue
        parts = line.rstrip('\n').split('\t')
        if len(parts) < 3 or not parts[0].strip().isdigit() or parts[1].strip() not in FIX_FIELDS:
            die(f'{path}:{n}: ожидается «номер JMdict<TAB>поле<TAB>значение», поле одно из {", ".join(FIX_FIELDS)}: {line!r}')
        fixes[int(parts[0])][parts[1].strip()] = parts[2].strip()
    log(f'fixes: {sum(map(len, fixes.values()))} from {path.name}')
    return fixes


FIX_FIELDS = ('seq', 'drop', 'word', 'en', 'ru', 'uz', 'example')


def load_example_uz(path):
    """tools/example_uz.tsv — Uzbek translations of the example sentences: Tatoeba id <TAB> Uzbek."""
    out = {}
    if not path.is_file():
        return out
    for n, line in enumerate(open(path, encoding='utf-8'), 1):
        if not line.strip() or line.startswith('#'):
            continue
        parts = line.rstrip('\n').split('\t')
        if len(parts) != 2 or not parts[0].isdigit() or not parts[1].strip():
            die(f'{path}:{n}: ожидается «номер предложения Tatoeba<TAB>перевод»: {line!r}')
        out[int(parts[0])] = parts[1].strip().replace('\u00ad', '')
    log(f'Uzbek example translations: {len(out)} from {path.name}')
    return out


def load_jlpt(data, fixes):
    rows, no_id = [], []
    for lv in LEVELS:
        path = data / 'jlpt' / f'n{lv[1]}.csv'
        with open(path, encoding='utf-8', newline='') as f:
            got = list(csv.DictReader(f))
        if not got or set(got[0]) != {'jmdict_seq', 'kana', 'kanji', 'waller_definition'}:
            die(f'{path}: неожиданный формат (ожидались колонки jmdict_seq,kana,kanji,waller_definition)')
        for r in got:
            if not r['jmdict_seq'] and r['kana']:  # a few N1 rows are single-kanji readings with no dictionary entry
                no_id.append(r['kanji'] or r['kana'])
                continue
            if not r['jmdict_seq'].isdigit() or not r['kana']:
                die(f'{path}: битая строка {r}')
            seq = int(r['jmdict_seq'])
            if 'seq' in fixes.get(seq, {}):
                seq = int(fixes[seq]['seq'])
            rows.append({'seq': seq, 'level': lv, 'kana': r['kana'].strip(), 'kanji': r['kanji'].strip(),
                         'waller': r['waller_definition']})
    if len(no_id) > 50:
        die('слишком много строк без jmdict_seq — списки JLPT повреждены?')
    return rows


def dedupe(rows, info, fixes):
    """One row per JMdict entry, in the easiest level. Waller sometimes lists a word twice (これ and 此れ) and the
    kana-only copy was matched to another entry (これ → the interjection "hey!"): such a row is dropped when a row
    with kanji has the same reading and the entry's meaning does not match the list's definition."""
    with_kanji = defaultdict(set)
    for r in rows:
        if r['kanji']:
            with_kanji[r['kana']].add(r['seq'])
    words, seen, lost, dupes, wrong = [], set(), [], 0, []
    for r in rows:
        e = info.get(r['seq'])
        if e is None:
            lost.append(r['kanji'] or r['kana'])
        elif (not r['kanji'] and with_kanji[r['kana']] - {r['seq']}
              and not overlap(r['waller'], ' '.join(g for s in e['senses'] if s['lang'] == 'eng' for g in s['gloss']))):
            wrong.append(r['kana'])
        elif r['seq'] in seen:
            dupes += 1
        elif 'drop' not in fixes.get(r['seq'], {}):
            seen.add(r['seq'])
            words.append(r)
    if len(lost) > len(rows) * 0.02:
        die(f'{len(lost)} слов из списков JLPT нет в JMdict — JMdict.gz слишком старый/новый или повреждён')
    log(f'JLPT lists: {len(words)} words ({dupes} listed twice — kept in the easier level; {len(wrong)} kana-only '
        f'copies with a wrong entry dropped: {"、".join(wrong[:12])}…; {len(lost)} not in this JMdict: {"、".join(lost[:12])})')
    return words


# ───────────────────────────── JMdict ─────────────────────────────

XML_LANG = '{http://www.w3.org/XML/1998/namespace}lang'
STD_ENTITIES = {'amp', 'lt', 'gt', 'quot', 'apos'}


def parse_jmdict(path, wanted):
    """Return (forms, readings, common, info): text → {seq}; seq → (kana…); {(kanji spelling, seq)} marked as common
    in JMdict; seq → details for the wanted words.

    JMdict codes like &v5k; are DTD entities; we keep them as the short code ("v5k") instead of the long text.
    """
    forms, readings, common, info = defaultdict(set), {}, set(), {}
    parser = ET.XMLPullParser(events=('end',))
    ent = re.compile(r'&([\w.-]+);')
    n = 0
    with gzip.open(path, 'rt', encoding='utf-8') as f:
        for line in f:
            if line.startswith('<JMdict>'):
                break
        else:
            die(f'{path}: это не JMdict (нет <JMdict>)')
        parser.feed('<JMdict>')
        for line in f:
            parser.feed(ent.sub(lambda m: m.group(0) if m.group(1) in STD_ENTITIES else m.group(1), line))
            for _, el in parser.read_events():
                if el.tag != 'entry':
                    continue
                n += 1
                seq = int(el.findtext('ent_seq'))
                kebs = [(k.findtext('keb'), [p.text for p in k.findall('ke_pri')]) for k in el.findall('k_ele')]
                rebs = [(r.findtext('reb'), [p.text for p in r.findall('re_pri')]) for r in el.findall('r_ele')]
                for t, _ in kebs + rebs:
                    forms[t].add(seq)
                readings[seq] = tuple(t for t, _ in rebs)
                common.update((t, seq) for t, p in kebs if p)
                if seq in wanted:
                    senses, pos = [], []
                    for s in el.findall('sense'):
                        gl = s.findall('gloss')
                        lang = gl[0].get(XML_LANG, 'eng') if gl else 'eng'
                        if lang == 'eng':
                            pos = [p.text for p in s.findall('pos')] or pos  # pos carries over to the next senses
                            senses.append({'lang': 'eng', 'pos': pos, 'misc': [m.text for m in s.findall('misc')],
                                           'gloss': [g.text for g in gl if g.text]})
                        elif lang in ('rus', 'uzb'):
                            senses.append({'lang': lang, 'gloss': [g.text for g in gl if g.text]})
                    info[seq] = {'kebs': kebs, 'rebs': rebs, 'senses': senses}
                el.clear()
                if n % 50000 == 0:
                    log(f'  JMdict: {n} entries…')
    if n < 100000:
        die(f'{path}: всего {n} статей — файл обрезан или повреждён (ожидается ~200 000)')
    log(f'JMdict: {n} entries')
    return forms, readings, common, info


def join_glosses(senses, limit=90):
    """'a, b; c' from the first senses, not longer than `limit` (but at least one sense). Returns (text, used sense numbers)."""
    parts, used, total = [], set(), 0
    for i, s in senses:
        g = ', '.join(dict.fromkeys(s['gloss'][:3]))
        if not g:
            continue
        if parts and total + len(g) + 2 > limit:
            break
        parts.append(g)
        used.add(i)
        total += len(g) + 2
        if len(parts) == 3:
            break
    return '; '.join(parts), used


def clean_ru(glosses, limit=80):
    """JMdict Russian glosses come from a printed dictionary: "1) дерево, деревцо", "{～の} древесный", "(см.) …".
    Keep the plain meanings, drop numbering, cross-references and derived forms, remove repeats."""
    plain, derived, notes = [], [], []
    for g in glosses:
        g = re.sub(r'^\(\([^)]*\)[^)]*\)\s*', '', g.strip())  # ((англ.) design) — origin of the word
        g = re.sub(r'^(\d+[.)]|[а-я]\))?\s*:?\s*', '', g).strip()  # 1) 2. а) :
        if not g or g.isdigit() or re.match(r'\((см|ср)\.\)|\(после|=', g) or 'инфикс' in g:
            continue
        g = re.sub(r'\s*\((см|ср)\.\).*$', '', g)
        g = re.sub(r'\(\(тж\.\)[^)]*\)\s*', '', g)  # ((тж.) 呑む) — another spelling
        m = re.match(r'^(\{[^}]*\}\s*)+', g)
        target = derived if m else plain
        if m:
            g = g[m.end():]
        g = tidy_ru(re.split(r',?\s*\{', g)[0]).strip(' ,;:')
        if g.startswith('(') and g.endswith(')') and g.count('(') == 1:  # "(счётный суф. для животных)"
            g = g[1:-1].strip()
            target = notes  # an explanation, not a meaning: shown only when the word has no plain meaning (本 → книга)
        # one-letter words are real meanings too (私 → я)
        if g and not g.endswith('.:') and (len(g) > 1 or re.fullmatch(r'[а-яё]', g)):
            target.append(g)
    out, seen, total = [], set(), 0
    for g in plain or derived or notes:
        for piece in split_top(g, ';'):
            items = [re.sub(r'^[а-я]\)\s*', '', i) for i in split_top(piece, ',')]
            items = [i for i in items if i and i not in seen and not re.search(r'[ぁ-ヿ一-鿿]', i)]
            if not items:
                continue
            piece = ', '.join(items)
            if out and total + len(piece) > limit:
                return '; '.join(out)
            seen.update(items)
            out.append(piece)
            total += len(piece) + 2
    return '; '.join(out)


def tidy_ru(g):
    """Repair what the printed dictionary's markup left behind: a lost dash ("район  включает"), sub-numbering
    ("а) …"), dates like "IV 1487.VII", and brackets that are not closed or not opened."""
    g = re.sub(r'\s*\b[IVX]+\s+\d{3,4}\.[IVX]+\b', '', g)
    g = re.sub(r'(^|\s)[а-е]\)\s+', r'\1', g)
    g = re.sub(r'(?<=\S) {2,}(?=\S)', ' — ', g)
    g = re.sub(r'\(\(', '(', g)
    g = re.sub(r'[(\[]\s*([;,]|$)', r'\1', g)  # "цветы вишни (" / "( ;"
    out, depth = [], []
    for c in g:
        if c in '([':
            depth.append(len(out))
        elif c in ')]':
            if not depth:
                continue  # closes nothing
            depth.pop()
        out.append(c)
    g = ''.join(out) + ')' * len(depth)
    g = re.sub(r'\(\s*\)|\[\s*\]', '', g)
    return re.sub(r'\s+', ' ', g).strip(' ,;:.') if g.endswith(('.', ':')) and not g.endswith(('п.', 'л.', 'д.')) else re.sub(r'\s+', ' ', g).strip(' ,;:')


def split_top(text, sep):
    """Split on `sep` outside brackets: "ячея (сети, сита), петля" → ["ячея (сети, сита)", "петля"]."""
    parts, depth, cur = [], 0, ''
    for ch in text:
        depth += ch in '([' and 1 or ch in ')]' and -1 or 0
        if ch == sep and depth <= 0:
            parts.append(cur.strip())
            cur = ''
        else:
            cur += ch
    parts.append(cur.strip())
    return [p for p in parts if p]


def word_pos(senses):
    eng = [s for s in senses if s['lang'] == 'eng']
    codes = set(eng[0]['pos']) if eng else set()
    if codes & {'adj-i', 'adj-ix'}:
        return 'adj'
    if any(re.match(r'v(1|2|4|5|k|r|s-|z|n)', c) for c in codes):
        return 'verb'
    if codes & {'n', 'pn', 'n-adv', 'n-t', 'n-suf', 'n-pref', 'num'} and 'exp' not in codes:
        return 'noun'
    if 'adj-na' in codes:
        return 'adj'
    if codes & {'adv', 'adv-to'}:
        return 'adv'
    return 'other'


STOP = {'the', 'and', 'for', 'one', 'something', 'someone', 'etc', 'with', 'out', 'make', 'get', 'have', 'become'}


def overlap(a, b):
    """Do two English definitions share a meaningful word (or its first 4 letters: prepare ~ preparation)?"""
    def stems(t):
        return {w[:4] for w in re.findall(r'[a-z]+', t.lower()) if len(w) > 2 and w not in STOP}
    return bool(stems(a) & stems(b)) or not a.strip()


def freq_band(info, form):
    """JMdict priority of the chosen spelling: nf01…nf48 (newspaper frequency, 500 words each), else 49/55/60."""
    pri = next((p for t, p in info['kebs'] + info['rebs'] if t == form), [])
    nf = [int(p[2:]) for p in pri if p.startswith('nf')]
    if nf:
        return nf[0]
    if set(pri) & {'news1', 'ichi1', 'spec1', 'gai1'}:
        return 49
    return 55 if pri else 60


# ───────────────────────────── Tatoeba ─────────────────────────────

TOKEN = re.compile(r'^(?P<hw>[^(\[{~]+)(?:\((?P<rd>[^)]+)\))?(?:\[(?P<sn>\d+)\])?(?:\{(?P<sf>[^}]+)\})?(?P<ok>~)?$')


def load_indices(path, forms, readings, common):
    """jpn_indices: for each sentence, which dictionary words it contains (made and checked by people).

    Returns sentence id → [(seq, surface form, sense number or None, checked)]. A token is used only when it
    points to exactly one JMdict entry and its surface form is really in the sentence text. If a kanji spelling
    fits several entries (JMdict added rare ones after the index was made), the only *common* one is taken;
    kana-only tokens (particles like は, に) that fit several entries are skipped.
    """
    out, stats = {}, Counter()
    with tarfile.open(path, 'r:bz2') as tar:
        member = next((m for m in tar.getmembers() if m.name.endswith('jpn_indices.csv')), None)
        if member is None:
            die(f'{path}: внутри нет jpn_indices.csv')
        for raw in tar.extractfile(member):
            parts = raw.decode('utf-8').rstrip('\r\n').split('\t')
            if len(parts) != 3:
                stats['bad line'] += 1
                continue
            sid, toks = int(parts[0]), []
            for t in parts[2].split():
                m = TOKEN.match(t.strip())
                if not m:
                    stats['bad token'] += 1
                    continue
                hw, rd = m['hw'], m['rd']
                if rd and rd.startswith('#') and rd[1:].isdigit():  # explicit JMdict id: が(#2028930)
                    cands = {int(rd[1:])}
                else:
                    cands = forms.get(hw, set())
                    if rd:
                        cands = {s for s in cands if rd in readings.get(s, ())}
                    if len(cands) > 1 and has_kanji(hw):
                        cands = {s for s in cands if (hw, s) in common} or cands
                if len(cands) != 1:
                    stats['ambiguous' if cands else 'unknown'] += 1
                    continue
                toks.append((next(iter(cands)), m['sf'] or hw, int(m['sn']) if m['sn'] else None, bool(m['ok'])))
                stats['ok'] += 1
            out[sid] = toks
    if len(out) < 50000:
        die(f'{path}: всего {len(out)} предложений — файл повреждён?')
    log(f'Tatoeba indices: {len(out)} sentences; tokens {dict(stats)}')
    return out


KANA = re.compile(r'^[ぁ-ゟァ-ヿ]+$')


def token_kana(hw, rd, sf, forms, readings):
    """Kana of one token as it is written in the sentence (愛する{愛してる} → あいしてる), or None when it is not certain.

    The headword's reading comes from the index (愛する(あいする)), from the JMdict id (が(#2028930)) or from JMdict when
    every entry with this spelling reads the same. The inflected part is kana in both headword and surface, so it is
    swapped at the end of the reading. Anything unsure → None, and the sentence is read from kanji with a warning."""
    sf = sf or hw
    if not has_kanji(sf):
        return sf
    if rd and rd.startswith('#') and rd[1:].isdigit():
        opts = {readings.get(int(rd[1:]), ('',))[0]}
    elif rd:
        opts = {rd}
    else:
        opts = {readings[q][0] for q in forms.get(hw, ()) if readings.get(q)}
    if len(opts) != 1:
        return None
    r = next(iter(opts))
    if not r or not KANA.match(r):
        return None
    i = 0
    while i < min(len(hw), len(sf)) and hw[i] == sf[i]:
        i += 1
    hw_tail, sf_tail = hw[i:], sf[i:]
    if has_kanji(hw_tail) or has_kanji(sf_tail) or not r.endswith(hw_tail):
        return None
    return r[:len(r) - len(hw_tail)] + sf_tail


def example_kana(path, chosen, forms, readings):
    """sentence id → the whole sentence in kana (for the device voice: it never misreads kana), only when every
    kanji in it has a certain reading. `chosen`: sentence id → Japanese text."""
    out, stats = {}, Counter()
    with tarfile.open(path, 'r:bz2') as tar:
        member = next(m for m in tar.getmembers() if m.name.endswith('jpn_indices.csv'))
        for raw in tar.extractfile(member):
            parts = raw.decode('utf-8').rstrip('\r\n').split('\t')
            if len(parts) != 3 or int(parts[0]) not in chosen:
                continue
            sid, ja = int(parts[0]), chosen[int(parts[0])]
            text, pos, ok = [], 0, True
            for t in parts[2].split():
                m = TOKEN.match(t.strip())
                if not m:
                    continue
                surface = m['sf'] or m['hw']
                k = ja.find(surface, pos)
                if k < 0:
                    continue
                kana = token_kana(m['hw'], m['rd'], m['sf'], forms, readings)
                if kana is None:
                    ok = False
                    break
                text += [ja[pos:k], kana]
                pos = k + len(surface)
            res = ''.join(text) + ja[pos:]
            if ok and not has_kanji(res):
                out[sid] = res
            stats['exact' if sid in out else 'from kanji'] += 1
    log(f'example readings: {dict(stats)}')
    return out


def load_links(path, keep):
    links = defaultdict(list)
    for r in tsv(path):
        if len(r) == 2 and r[0].isdigit() and int(r[0]) in keep:
            links[int(r[0])].append(int(r[1]))
    return links


def load_sentences(path, keep):
    out = {}
    for r in tsv(path):
        if len(r) >= 3 and r[0].isdigit() and int(r[0]) in keep:
            out[int(r[0])] = r[2].strip()
    return out


def load_audio(path, allow_nc):
    """sentence id → (audio id, author, license) for recordings whose license allows reuse outside Tatoeba.

    Recordings with an empty license may not be reused at all; NC (non-commercial) ones only with --allow-nc.
    """
    out, lic = {}, Counter()
    for r in tsv(path):
        if len(r) < 4 or not r[0].isdigit():
            continue
        license_ = r[3].strip()
        lic[license_ or '(none)'] += 1
        ok = license_.startswith('CC') and ('NC' not in license_ or allow_nc)
        if ok and int(r[0]) not in out:
            out[int(r[0])] = (r[1], r[2], license_)
    log(f'Tatoeba recordings by license: {dict(lic)} → reusable here: {len(out)}')
    return out


# ───────────────────────────── build ─────────────────────────────

def build(args):
    data = Path(args.data).resolve()
    ensure_files(data, args.download)
    fixes = load_fixes(Path(args.fixes))
    rows = load_jlpt(data, fixes)
    forms, readings, common, info = parse_jmdict(data / 'JMdict.gz', {r['seq'] for r in rows})
    jlpt = dedupe(rows, info, fixes)
    level_of = {w['seq']: w['level'] for w in jlpt}

    indices = load_indices(data / 'tatoeba' / 'jpn_indices.tar.bz2', forms, readings, common)
    del common
    by_word = defaultdict(list)  # seq → [(sid, surface, sense, checked)]
    for sid, toks in indices.items():
        for seq, sf, sn, ok in toks:
            if seq in level_of:
                by_word[seq].append((sid, sf, sn, ok))
    need = {sid for v in by_word.values() for sid, *_ in v}
    jpn = load_sentences(data / 'tatoeba' / 'jpn_sentences.tsv.bz2', need)
    log(f'Japanese sentences: {len(jpn)}')
    links = {lang: load_links(data / 'tatoeba' / f'jpn-{lang}_links.tsv.bz2', need) for lang in ('eng', 'rus', 'uzb')}
    trans = {}
    for lang in ('eng', 'rus', 'uzb'):
        ids = {i for v in links[lang].values() for i in v}
        trans[lang] = load_sentences(data / 'tatoeba' / f'{lang}_sentences.tsv.bz2', ids)
        log(f'{lang} translations: {len(trans[lang])}')
    audio = load_audio(data / 'tatoeba' / 'jpn_sentences_with_audio.tsv.bz2', args.allow_nc)

    ex_uz = load_example_uz(Path(__file__).with_name('example_uz.tsv'))

    def translation(sid, lang):
        found = [trans[lang][i] for i in links[lang].get(sid, []) if i in trans[lang]]
        return min(found, key=len) if found else ''

    level_rank = {lv: i for i, lv in enumerate(LEVELS)}

    # ── words: spelling, translations, part of speech, frequency
    words, suspicious = [], []
    for w in jlpt:
        e = info[w['seq']]
        kebs, rebs = [t for t, _ in e['kebs']], [t for t, _ in e['rebs']]
        word = w['kanji'] if w['kanji'] in kebs else (w['kana'] if not w['kanji'] else (kebs[0] if kebs else w['kana']))
        reading = w['kana'] if w['kana'] in rebs else rebs[0]
        eng = [(i, s) for i, s in enumerate((s for s in e['senses'] if s['lang'] == 'eng'), 1)]
        eng_main = [(i, s) for i, s in eng if not set(s['misc']) & {'arch', 'obs', 'rare', 'obsc'}] or eng
        en, en_senses = join_glosses(eng_main)
        ru = clean_ru([g for s in e['senses'] if s['lang'] == 'rus' for g in s['gloss']])
        uz, _ = join_glosses(list(enumerate((s for s in e['senses'] if s['lang'] == 'uzb'), 1)))
        fx = fixes.get(w['seq'], {})
        word, en, ru, uz = fx.get('word', word), fx.get('en', en), fx.get('ru', ru), fx.get('uz', uz)
        if not en:
            die(f'JMdict {w["seq"]} ({word}): нет английского перевода')
        if not overlap(w['waller'], ' '.join(g for s in e['senses'] if s['lang'] == 'eng' for g in s['gloss'])):
            suspicious.append(f'{w["level"]}\t{w["seq"]}\t{word}\t{reading}\t{w["waller"]}\t{en}')
        # several readings for this spelling in JMdict (汚れ よごれ/けがれ, 上る のぼる/あがる): the card maker of imported
        # books then needs the furigana printed in the book to know which word it is
        amb = has_kanji(word) and len({r for s in forms.get(word, ()) for r in readings.get(s, ())}) > 1
        words.append({'w': w, 'word': word, 'reading': reading, 'en': en, 'ru': ru, 'uz': uz, 'senses': en_senses, 'amb': amb,
                      'pos': word_pos(e['senses']), 'band': freq_band(e, word), 'count': len(by_word[w['seq']])})

    check = ROOT / '.work' / 'vocab_check.tsv'
    check.parent.mkdir(parents=True, exist_ok=True)
    check.write_text('level\tjmdict_seq\tword\treading\tJLPT list says\tJMdict says\n' + '\n'.join(suspicious) + '\n',
                     encoding='utf-8')
    log(f'{len(suspicious)} words where the JLPT list and JMdict meanings share no word — mostly fine (synonyms), '
        f'but check them: {check}  (fix in tools/vocab_fixes.tsv)')

    # ── examples: easy/frequent words choose first, the same sentence is not reused if another one fits
    used = Counter()
    order = sorted(words, key=lambda x: (level_rank[x['w']['level']], -x['count'], x['band']))
    for x in order:
        seq, lv = x['w']['seq'], level_rank[x['w']['level']]
        forced = fixes.get(seq, {}).get('example')
        if forced == '-':
            continue
        best = None
        for sid, sf, sn, ok in by_word[seq]:
            ja = jpn.get(sid, '')
            if forced and str(sid) != forced:
                continue
            if not ja or sf not in ja or (len(ja) > MAX_EXAMPLE_LEN and not forced) or (sn and sn not in x['senses']):
                continue
            en, ru = translation(sid, 'eng'), translation(sid, 'rus')
            if not en and not ru:
                continue
            hard = sum(1 for s, f, *_ in indices[sid] if s != seq and has_kanji(f)
                       and level_rank.get(level_of.get(s, ''), 9) > lv)
            score = (3 * hard + len(ja) / 8 + (0 if ru else 4) + (0 if en else 1) + (0 if ok else 1.5)
                     + 6 * used[sid] + (0 if sf.startswith(x['word'][:1]) else 0.5) - (1 if sid in audio else 0))
            if best is None or score < best[0]:
                best = (score, sid, sf, ja, en, ru)
        if forced and not best:
            die(f'vocab_fixes.tsv: предложение {forced} не подходит к слову {x["word"]} (его нет в индексе Tatoeba '
                f'для этого слова или у него нет перевода)')
        if best:
            _, sid, sf, ja, en, ru = best
            used[sid] += 1
            x['ex'] = {'sid': sid, 'hl': sf, 'ja': ja, 'en': en, 'ru': ru, 'uz': ex_uz.get(sid) or translation(sid, 'uzb')}

    # ── kana reading of every example, so the device voice reads it exactly (it can misread kanji: 行った)
    kana = example_kana(data / 'tatoeba' / 'jpn_indices.tar.bz2', {x['ex']['sid']: x['ex']['ja'] for x in words if 'ex' in x},
                        forms, readings)
    del forms, readings
    for x in words:
        if 'ex' in x and x['ex']['sid'] in kana:
            x['ex']['kana'] = kana[x['ex']['sid']]

    # ── recordings (optional, cached in --data/tatoeba/audio, copied to content/audio/tatoeba)
    cache = data / 'tatoeba' / 'audio'
    adir = OUT / 'audio' / 'tatoeba'
    if adir.exists():
        shutil.rmtree(adir)
    want = [(x, audio[x['ex']['sid']]) for x in words if 'ex' in x and x['ex']['sid'] in audio]
    if args.audio and want:
        cache.mkdir(parents=True, exist_ok=True)
        todo = [a for _, a in want if not (cache / f'{a[0]}.mp3').exists()]
        log(f'recordings: {len(want)} usable, {len(todo)} to download (cached in {cache})')
        for i, (aid, *_rest) in enumerate(dict.fromkeys(todo), 1):
            try:
                req = urllib.request.Request(AUDIO_URL.format(aid), headers={'User-Agent': 'nihongo-app build_vocab.py'})
                with urllib.request.urlopen(req, timeout=30) as r:
                    body = r.read()
                if len(body) < 500:
                    raise OSError('empty file')
                (cache / f'{aid}.mp3').write_bytes(body)
            except OSError as e:
                log(f'  recording {aid} failed: {e} (will be voiced by the device instead)')
            if i % 20 == 0:
                log(f'  {i}/{len(todo)}')
            time.sleep(0.3)  # be polite to tatoeba.org
    credits = []
    for x, (aid, user, license_) in want:
        if (cache / f'{aid}.mp3').exists():
            adir.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(cache / f'{aid}.mp3', adir / f'{aid}.mp3')
            x['ex']['audio'] = f'audio/tatoeba/{aid}.mp3'
            x['ex']['credit'] = f'{user}, {license_}, tatoeba.org #{x["ex"]["sid"]}'
            credits.append(f'{aid}.mp3\tsentence {x["ex"]["sid"]}\t{user}\t{license_}\thttps://tatoeba.org/sentences/show/{x["ex"]["sid"]}')
    if credits:
        (adir / 'CREDITS.txt').write_text('Sentence recordings from Tatoeba (https://tatoeba.org), reused under their licenses:\n'
                                          + '\n'.join(sorted(set(credits))) + '\n', encoding='utf-8')
    elif want and not args.audio:
        log(f'recordings: {len(want)} could be used — add --audio to download them')

    # ── chapters → sections, ordered by part of speech, then frequency
    levels, out = [], {}
    for lv in LEVELS:
        lw = [x for x in words if x['w']['level'] == lv]
        if len(lw) < 300:
            die(f'{lv}: только {len(lw)} слов — списки JLPT повреждены?')
        groups = {g: sorted((x for x in lw if x['pos'] == g), key=lambda x: (-x['count'], x['band'])) for g, _ in GROUPS}
        for g in ('adv', 'adj', 'verb'):  # tiny groups are merged into "other"
            if 0 < len(groups[g]) < 15:
                groups['other'] += groups.pop(g)
            if g not in groups:
                groups[g] = []
        chapters, num, sec_n, recs = [], 0, 0, []
        for g, gtitle in GROUPS:
            gw = groups[g]
            if not gw:
                continue
            k = max(1, round(len(gw) / SECTION_SIZE))
            chunks, start = [], 0
            for i in range(k):
                size = len(gw) // k + (1 if i < len(gw) % k else 0)
                chunks.append(gw[start:start + size])
                start += size
            parts = [chunks[i:i + SECTIONS_PER_CHAPTER] for i in range(0, len(chunks), SECTIONS_PER_CHAPTER)]
            for pi, part in enumerate(parts, 1):
                suffix = f' ({pi})' if len(parts) > 1 else ''
                ch = {'n': len(chapters) + 1, 'title': {k_: v + suffix for k_, v in gtitle.items()}, 'sections': []}
                chapters.append(ch)
                for chunk in part:
                    sec_n += 1
                    key = f'{lv}-j{ch["n"]}-{sec_n}'
                    first = num + 1
                    for x in chunk:
                        num += 1
                        recs.append(make_word(x, lv, num, ch['n'], sec_n, key))
                    head = chunk[:3]
                    def short(t):  # noqa: E306 — first meaning of a gloss list
                        t = re.sub(r'^(\([^)]*\)\s*)+', '', split_top(t, ';')[0])  # "(воен.) группа" → "группа"
                        return split_top(t, ',')[0].replace('[', '').replace(']', '').strip()
                    ch['sections'].append({
                        'n': sec_n, 'key': key, 'track': 0, 'count': len(chunk), 'range': [first, num],
                        'title': {'ja': '・'.join(x['word'] for x in head) + '…',
                                  'en': ' · '.join(short(x['en']) for x in head) + ' …',
                                  'ru': ' · '.join(short(x['ru'] or x['en']) for x in head) + ' …',  # noqa: E501
                                  'uz': ' · '.join(short(x['uz'] or x['ru'] or x['en']) for x in head) + ' …'}})
        levels.append({'id': lv, 'idPrefix': f'{lv}-w', 'count': len(recs), 'chapters': chapters,
                       'book': {'title': f'JLPT {lv} 単語', 'title_en': f'JLPT {lv} vocabulary · JMdict + Tatoeba (free)',
                                'author': 'JLPT list: Jonathan Waller (tanos.co.uk, CC BY) · JMdict ids: stephenmk/yomitan-jlpt-vocab',
                                'publisher': 'EDRDG JMdict (CC BY-SA 4.0) · Tatoeba (CC BY 2.0 FR)'}})
        out[lv] = recs
    validate(levels, out)
    write(levels, out)
    build_kanji(data)


def make_word(x, lv, num, chapter, section, key):
    fb = []  # which texts are a stand-in from another language (shown with a mark on the site)

    def pick(field, own, *alts):
        if own:
            return own
        for lang, txt in alts:
            if txt:
                fb.append(f'{field}:{lang}')
                return txt
        return ''

    ex = x.get('ex')
    # the id is the JMdict entry, not the position: progress stays on its word when the lists change
    rec = {
        'id': f'{lv}-w{x["w"]["seq"]}', 'level': lv, 'num': num, 'chapter': chapter, 'section': section, 'sectionKey': key,
        'word': x['word'], 'reading': x['reading'], 'hasKanji': has_kanji(x['word']),
        'tr': {'en': x['en'], 'ru': pick('tr.ru', x['ru'], ('en', x['en'])),
               'uz': pick('tr.uz', x['uz'], ('ru', x['ru']), ('en', x['en']))},
        'ex': {'ja': '', 'en': '', 'ru': '', 'uz': ''},
        'audio': {'word': '', 'example': ''},
        'src': {'jmdict': x['w']['seq']},
    }
    if ex:
        rec['ex'] = {'ja': ex['ja'], 'en': pick('ex.en', ex['en'], ('ru', ex['ru'])),
                     'ru': pick('ex.ru', ex['ru'], ('en', ex['en'])),
                     'uz': pick('ex.uz', ex['uz'], ('ru', ex['ru']), ('en', ex['en']))}
        if ex.get('kana'):
            rec['ex']['kana'] = ex['kana']
        rec['hl'] = ex['hl']
        rec['src']['tatoeba'] = ex['sid']
        if ex.get('audio'):
            rec['audio']['example'] = ex['audio']
            rec['credit'] = ex['credit']
    if x.get('amb'):
        rec['amb'] = True
    if fb:
        rec['fb'] = fb
    return rec


def build_kanji(data):
    """content/kanji.json: readings and English meanings of the common kanji, for the kanji cards that the import
    makes from kanji books (the cards' example words and their RU/UZ translations come from the vocabulary)."""
    path = data / 'kanjidic2.xml.gz'
    if not path.is_file():
        log(f'{path.name} not found — kanji cards of imported books will have no readings (python3 tools/build_vocab.py --download)')
        return
    out = {}
    with gzip.open(path, 'rb') as f:
        for _, el in ET.iterparse(f):
            if el.tag != 'character':
                continue
            misc = el.find('misc')
            grade, jlpt, freq = (misc.findtext(t) for t in ('grade', 'jlpt', 'freq'))
            if grade or jlpt or freq:  # the ~2500 kanji in use; rare ones are left out
                rm = el.find('reading_meaning/rmgroup')
                rd = lambda t: [r.text for r in rm.findall('reading') if r.get('r_type') == t] if rm is not None else []  # noqa: E731
                out[el.findtext('literal')] = {
                    'on': rd('ja_on'), 'kun': rd('ja_kun'),
                    'en': [m.text for m in rm.findall('meaning') if m.get('m_lang') is None][:4] if rm is not None else [],
                    'strokes': int(misc.findtext('stroke_count') or 0), 'grade': int(grade or 0), 'jlpt': int(jlpt or 0),
                }
            el.clear()
    (OUT / 'kanji.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    log(f'kanji: {len(out)} → {OUT / "kanji.json"}')


CYRILLIC = re.compile(r'[\u0400-\u04ff]')


def validate(levels, out):
    ids, problems = set(), []
    for lv in levels:
        ws = out[lv['id']]
        for i, w in enumerate(ws, 1):
            if w['id'] in ids:
                problems.append(f'duplicate id {w["id"]}')
            ids.add(w['id'])
            if w['num'] != i or not w['word'] or not w['reading'] or not w['tr']['en']:
                problems.append(f'broken word {w["id"]}: {w}')
            if w['ex']['ja'] and w['hl'] not in w['ex']['ja']:
                problems.append(f'{w["id"]}: example does not contain the word: {w["ex"]["ja"]}')
            if w['ex']['ja'] and not (w['ex']['ru'] or w['ex']['en']):
                problems.append(f'{w["id"]}: example without translation')
            if w['ex'].get('kana') and (has_kanji(w['ex']['kana']) or not KANA.match(re.sub(r'[^ぁ-ゟァ-ヿ一-鿿]', '', w['ex']['kana']))):
                problems.append(f'{w["id"]}: example reading is not kana: {w["ex"]["kana"]}')
            if has_kanji(w['reading']):
                problems.append(f'{w["id"]}: word reading is not kana: {w["reading"]}')
            if 'tr.uz' not in w.get('fb', []) and CYRILLIC.search(w['tr']['uz']):
                problems.append(f'{w["id"]}: Uzbek translation has Cyrillic letters (Uzbek is written in Latin): {w["tr"]["uz"]}')
        secs = [s for c in lv['chapters'] for s in c['sections']]
        if sum(s['count'] for s in secs) != len(ws) or any(not 1 <= s['count'] <= 30 for s in secs):
            problems.append(f'{lv["id"]}: section sizes are wrong')
        for s in secs:
            if any(w['sectionKey'] != s['key'] for w in ws[s['range'][0] - 1:s['range'][1]]):
                problems.append(f'{lv["id"]}: section {s["key"]} range does not match its words')
    if problems:
        die('проверка не прошла / validation failed:\n  ' + '\n  '.join(problems[:30]))


def write(levels, out):
    OUT.mkdir(parents=True, exist_ok=True)
    # sound clips cut from the paid Tango CDs must not be served on a public site: move them out of public/
    for lv in ('N3', 'N2'):
        old = OUT / 'audio' / lv
        if old.is_dir():
            PRIVATE_STASH.mkdir(parents=True, exist_ok=True)
            dst = PRIVATE_STASH / lv
            if dst.exists():
                shutil.rmtree(old)
            else:
                shutil.move(str(old), str(dst))
            log(f'moved private Tango audio {old} → {dst} (used again by --private-tango)')
    for lv, ws in out.items():
        tmp = OUT / f'{lv}.json.tmp'
        tmp.write_text(json.dumps(ws, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        tmp.replace(OUT / f'{lv}.json')
    tmp = OUT / 'levels.json.tmp'
    tmp.write_text(json.dumps({'source': 'free', 'built': time.strftime('%Y-%m-%d'), 'levels': levels},
                              ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    tmp.replace(OUT / 'levels.json')

    print('\n══════ Отчёт / report ══════')
    print(f'{"level":6} {"words":>6} {"sections":>8} {"example":>8} {"RU word":>8} {"RU ex.":>7} {"UZ word":>8} {"UZ ex.":>7} {"rec.audio":>9} {"ex.exact":>8}')
    tot = Counter()
    for lv in levels:
        ws = out[lv['id']]
        n = len(ws)
        c = Counter()
        for w in ws:
            fb = set(w.get('fb', []))
            c['ex'] += bool(w['ex']['ja'])
            c['ru'] += 'tr.ru:en' not in fb
            c['exru'] += bool(w['ex']['ja']) and 'ex.ru:en' not in fb
            c['uz'] += not any(f.startswith('tr.uz') for f in fb)
            c['exuz'] += bool(w['ex']['ja']) and not any(f.startswith('ex.uz') for f in fb)
            c['audio'] += bool(w['audio']['example'])
            c['kana'] += bool(w['ex'].get('kana')) or bool(w['audio']['example'])
        tot.update(c)
        tot['n'] += n
        secs = sum(len(ch['sections']) for ch in lv['chapters'])
        pct = lambda k: f'{100 * c[k] / n:.0f}%'  # noqa: E731
        print(f'{lv["id"]:6} {n:6} {secs:8} {pct("ex"):>8} {pct("ru"):>8} {pct("exru"):>7} {pct("uz"):>8} {pct("exuz"):>7} {pct("audio"):>9} {f'{100 * c["kana"] / max(1, c["ex"]):.0f}%':>8}')
    n = tot['n']
    print(f'{"all":6} {n:6} {"":8} {100 * tot["ex"] / n:7.0f}% {100 * tot["ru"] / n:7.0f}% {100 * tot["exru"] / n:6.0f}% '
          f'{100 * tot["uz"] / n:7.0f}% {100 * tot["exuz"] / n:6.0f}% {100 * tot["audio"] / n:8.0f}% {100 * tot["kana"] / max(1, tot["ex"]):7.0f}%')
    print('example   = has a Tatoeba sentence that contains the word (others show no example)')
    print('RU/UZ     = own translation; the rest shows EN/RU instead, marked on the site')
    print('rec.audio = example recorded by a person (license allows reuse); the rest gets synthesised audio: VOICEVOX if installed, else Open JTalk (tools/build_tts.py)')
    print('ex.exact  = examples with a checked kana reading (or a recording): spoken exactly; the rest is read from kanji')
    print('            and marked ≈ on the site. Words are always spoken from a reading checked against the dictionary.')
    print(f'\nГотово / done: {OUT}  ({time.time() - T0:.0f}s)')
    tts = ROOT / '.work' / 'tts-venv' / 'bin' / 'python'
    if tts.exists():  # the word/example audio refers to this build's texts: make it again (cached, fast)
        print('\n── Озвучка / audio: tools/build_tts.py ──', flush=True)
        subprocess.run([str(tts), '-I', str(Path(__file__).with_name('build_tts.py'))], check=True)
    else:
        print('\nОзвучки слов нет (нет .work/tts-venv) — сайт читает голосом устройства. Как сделать файлы: см. tools/build_tts.py')


def private_tango(argv):
    print('\n!!! PRIVATE BUILD from the paid books N3/N2 Tango — for your own use only, DO NOT PUBLISH !!!\n', flush=True)
    for lv in ('N3', 'N2'):  # put back the clips the free build moved away
        src, dst = PRIVATE_STASH / lv, OUT / 'audio' / lv
        if src.is_dir() and not dst.exists():
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(src), str(dst))
    for lv in ('N5', 'N4', 'N1'):  # levels the Tango books do not have
        (OUT / f'{lv}.json').unlink(missing_ok=True)
    shutil.rmtree(OUT / 'audio' / 'tatoeba', ignore_errors=True)
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import build_content
    sys.argv = ['build_content.py', *argv]
    build_content.main()


def main():
    if '--private-tango' in sys.argv:
        return private_tango([a for a in sys.argv[1:] if a != '--private-tango'])
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--data', default=str(DEFAULT_DATA), help=f'folder with the data files (default: {DEFAULT_DATA})')
    ap.add_argument('--fixes', default=str(Path(__file__).with_name('vocab_fixes.tsv')),
                    help='your corrections (default: tools/vocab_fixes.tsv)')
    ap.add_argument('--download', action='store_true', help='download the data files that are missing')
    ap.add_argument('--audio', action='store_true', help='download Tatoeba recordings of the chosen examples (cached)')
    ap.add_argument('--allow-nc', action='store_true',
                    help='also use recordings licensed "NC" (non-commercial only: OK for free lessons, not for paid courses)')
    ap.add_argument('--private-tango', action='store_true', help='PRIVATE: old build from the paid Tango books (see build_content.py)')
    build(ap.parse_args())


if __name__ == '__main__':
    main()
