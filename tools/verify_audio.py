"""Does every word and every example sound as it is written? Speech recognition listens to each clip the site plays
and compares what it heard with the card's text; what does not match is repaired.

    .work/venv/bin/python -I tools/verify_audio.py                 # check: the dictionary and every imported book
    .work/venv/bin/python -I tools/verify_audio.py --fix           # and repair
    .work/venv/bin/python -I tools/verify_audio.py --book my-…     # one book only (the import runs this by itself)
    .work/venv/bin/python -I tools/verify_audio.py --dict-only

For each card: the word's clip must say the word's reading, the example's clip the example (its kana reading).
  • Synthesised clips (Open JTalk, audio/tts/…) are checked by the synthesiser itself: it tells how it reads a text,
    and the clip must be the one made from a text read exactly as the card's kana (tools/build_tts.py's check). That is
    surer than listening, and instant. A clip made from text it reads otherwise is made again from the kana.
  • Recordings (pieces of a CD, Tatoeba recordings) are heard by faster-whisper "small"; one that does not match is
    heard again by the more accurate "medium".
Repairs:
  • a clip cut from a CD (word books) — the right piece is looked for in the recording around it (tools/align_audio.py:
    the clip that says more than the card is trimmed to the card's sentence, a shifted clip is moved);
  • synthesised speech (Open JTalk) that reads a kanji wrongly — synthesised again from the kana reading;
  • a card without any audio (it was read by the device voice from kanji, often wrongly) — synthesised from its kana.
Clips that are still doubtful (very short words the recognition cannot hear surely) are listed for a person to listen
to: .work/audio_check/report.txt. What was heard is cached (.work/audio_check/heard.json): a second run is quick.
Setup: .work/venv/bin/pip install faster-whisper pykakasi pyopenjtalk-plus==0.4.1.post9
"""
import argparse
import hashlib
import json
import re
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tools'))
from align_audio import RATE, Ear, chunks, kana, load, repair, score  # noqa: E402

CONTENT = ROOT / 'frontend' / 'public' / 'content'
BOOKS = ROOT / 'backend' / 'data' / 'books'
WORK = ROOT / '.work' / 'audio_check'
VOICE = 'mei_normal-v1'  # the same names as tools/build_tts.py: a clip made here is the clip it would make


def tts_file(text: str, speed: float) -> str:
    """Synthesise `text` (cached by its text, like build_tts.py) → 'audio/tts/<name>.mp3'."""
    import numpy as np
    import pyopenjtalk
    name = hashlib.sha1(f'{VOICE}|{speed}|{text}'.encode()).hexdigest()[:20]
    dst = CONTENT / 'audio' / 'tts' / f'{name}.mp3'
    if not dst.is_file():
        x, sr = pyopenjtalk.tts(text, speed=speed)
        pad = np.zeros(int(sr * 0.12))
        pcm = np.clip(np.concatenate([pad, x, pad]), -32768, 32767).astype(np.int16).tobytes()
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(sr), '-ac', '1', '-i', '-', '-ar', '24000', '-ac', '1',
                        '-c:a', 'libmp3lame', '-b:a', '40k', str(dst)], input=pcm, check=True)
    return f'audio/tts/{name}.mp3'


def tts_ok(path: str, expected: list[str], word: bool) -> str | None:
    """A synthesised clip: None when it is the clip of a text Open JTalk reads exactly as the kana; else the right clip."""
    from build_tts import VOICE as V, choose, same
    written, reading = (expected[1], expected[0]) if len(expected) > 1 else (expected[0], expected[0])
    reading = re.sub(r'（.*?）|\(.*?\)', '', reading)
    say, exact = choose(written, reading)
    speed = 0.9 if word else 1.0
    if say and exact and path == f"audio/tts/{hashlib.sha1(f'{V}|{speed}|{say}'.encode()).hexdigest()[:20]}.mp3":
        return None
    if say and exact and (word or say == written):
        return tts_file(say, speed)
    if word and reading and same(reading, reading):  # a word: the dictionary's reading is sure — say the kana
        return tts_file(reading, speed)
    # an example whose kana (made by machine) and the synthesiser disagree — often the kana is the wrong one
    # (それはなにですか / 何ですか = なん): the clip is kept and listed for a person to listen to
    return 'doubt'


def kana_only(text: str) -> str:
    """The text in hiragana (for the synthesiser: kana are never misread)."""
    return re.sub(r'\s+', '', ''.join(x['hira'] for x in __import__('pykakasi').kakasi().convert(text)))


class Clips:
    """Every clip the site plays, once (the same file / piece is shared by many cards)."""

    def __init__(self):
        self.items: dict[tuple, dict] = {}

    def add(self, file: Path, span, expected: list[str], owner):
        if not file.is_file() or not expected or not expected[0]:
            return
        key = (str(file), tuple(span) if span else None)
        it = self.items.setdefault(key, {'file': file, 'span': span, 'expected': expected, 'owners': []})
        it['owners'].append(owner)


def collect(args) -> tuple[Clips, list]:
    clips, changed_files = Clips(), []
    if not args.book:
        for lv in ['N5', 'N4', 'N3', 'N2', 'N1']:
            path = CONTENT / f'{lv}.json'
            words = json.loads(path.read_text(encoding='utf-8'))
            for w in words:
                a = w.get('audio') or {}
                if a.get('word'):
                    clips.add(CONTENT / a['word'], None, [w['reading'], w['word']], ('dict', lv, w['id'], 'word'))
                if a.get('example') and w['ex'].get('ja'):
                    clips.add(CONTENT / a['example'], None, [w['ex'].get('kana') or w['ex']['ja'], w['ex']['ja']], ('dict', lv, w['id'], 'example'))
    if not args.dict_only:
        for bj in sorted(BOOKS.glob('my-*/book.json')):
            if args.book and bj.parent.name != args.book:
                continue
            book = json.loads(bj.read_text(encoding='utf-8'))
            tracks = {t['id']: t for g in book['groups'] for u in g['units'] for t in u.get('tracks') or []}
            for g in book['groups']:
                for u in g['units']:
                    for w in u.get('words') or []:
                        a = w.setdefault('audio', {})
                        ex = (w.get('ex') or {}).get('ja', '')
                        track = tracks.get(str(w.get('track'))) if w.get('track') is not None else None
                        if w.get('wt') and track:  # a piece of the CD
                            clips.add(bj.parent / track['file'], w['wt'], [w.get('r') or w['w'], w['w']], ('book', bj, w['n'], 'word'))
                        elif a.get('word'):
                            clips.add(CONTENT / a['word'], None, [w.get('r') or w['w'], w['w']], ('book', bj, w['n'], 'word'))
                        if w.get('et') and track and ex:
                            clips.add(bj.parent / track['file'], w['et'], [ex], ('book', bj, w['n'], 'example'))
                        elif a.get('example') and ex:
                            clips.add(CONTENT / a['example'], None, [a.get('kana') or ex, ex], ('book', bj, w['n'], 'example'))
                        # a card with no audio at all was read by the device voice from kanji: give it real audio
                        # (kanji cards read their kana readings — the device voice reads kana right — and keep it)
                        if args.fix and not a.get('word') and not w.get('wt') and not w.get('kanji') and (w.get('r') or w.get('w')):
                            a['word'] = tts_file(re.sub(r'（.*?）|\(.*?\)', '', w.get('r') or w['w']), 0.9)
                            clips.add(CONTENT / a['word'], None, [w.get('r') or w['w'], w['w']], ('book', bj, w['n'], 'word'))
                            changed_files.append(bj)
                        if args.fix and ex and not a.get('example') and not w.get('et') and not w.get('kanji'):
                            a['example'] = tts_file(a.get('kana') or kana_only(ex), 1.0)
                            clips.add(CONTENT / a['example'], None, [a.get('kana') or ex, ex], ('book', bj, w['n'], 'example'))
                            changed_files.append(bj)
            if bj in changed_files:
                bj.write_text(json.dumps(book, ensure_ascii=False), encoding='utf-8')
    return clips, changed_files


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--fix', action='store_true')
    ap.add_argument('--book')
    ap.add_argument('--dict-only', action='store_true')
    ap.add_argument('--limit', type=int, default=0, help='check only the first N clips (a try)')
    args = ap.parse_args()
    WORK.mkdir(parents=True, exist_ok=True)
    cache_p = WORK / 'heard.json'
    heard = json.loads(cache_p.read_text(encoding='utf-8')) if cache_p.is_file() else {}
    clips, _ = collect(args)
    ear, t0 = Ear(), time.time()
    audio_cache: dict[str, tuple] = {}
    ok, fixed, doubt, i = 0, [], [], 0
    edits: dict[Path, dict] = {}  # book.json → {n: {field: new value}}
    dict_edits: dict[str, dict] = {}  # level → {word id: {field: path}}
    items = list(clips.items.values())[:args.limit or None]
    for it in items:
        i += 1
        if i % 200 == 0:
            cache_p.write_text(json.dumps(heard, ensure_ascii=False), encoding='utf-8')
            print(f'  {i}/{len(items)}  ok {ok}, fixed {len(fixed)}, doubtful {len(doubt)}  ({time.time() - t0:.0f}s)', flush=True)
        rel = str(it['file'].relative_to(CONTENT)) if it['file'].is_relative_to(CONTENT) else ''
        if rel.startswith('audio/tts/') and not it['span']:  # synthesised: the synthesiser's own reading decides
            word = it['owners'][0][3] == 'word'
            right = tts_ok(rel, it['expected'], word)
            if right is None or right == rel:
                ok += 1
                continue
            if right == 'doubt':
                doubt.append(f"{it['owners'][0][2]}\t{it['owners'][0][3]}\t{it['expected'][1 if len(it['expected']) > 1 else 0][:40]}\t"
                             f"the kana «{it['expected'][0][:30]}» and the synthesiser read it differently — listen")
                continue
            what = f"{it['owners'][0][2]}\t{it['owners'][0][3]}\t{it['expected'][0][:40]}\tsynthesised from a text read otherwise"
            if args.fix:
                for o in it['owners']:
                    target = dict_edits.setdefault(o[1], {}) if o[0] == 'dict' else edits.setdefault(o[1], {})
                    target.setdefault(o[2], {})[o[3]] = right
                fixed.append(what + ' → synthesised from the checked reading')
            else:
                doubt.append(what)
            continue
        key = f"{it['file'].relative_to(ROOT)}|{it['span']}"
        f = str(it['file'])
        if f not in audio_cache:
            audio_cache.clear()  # one recording at a time in memory
            audio_cache[f] = (load(it['file']),)
        audio = audio_cache[f][0]
        a, b = (it['span'] if it['span'] else (0, len(audio) / RATE))
        if key not in heard:
            heard[key] = ear.hear(audio, a, b)
        s = score(it['expected'], heard[key])
        if s < 0.75:
            s = max(s, score(it['expected'], ear.hear(audio, a, b, accurate=True)))
        if s >= 0.7 or len(kana(it['expected'][0])) <= 2 and s >= 0.5:
            ok += 1
            continue
        owner = it['owners'][0]
        what = f"{owner[2]}\t{owner[3]}\t{it['expected'][0][:40]}\theard «{heard[key][:40]}» ({s:.0%})"
        if not args.fix:
            doubt.append(what)
            continue
        if it['span']:  # a piece of a CD: find the right piece around it
            fix = repair(ear, audio, chunks(audio), it['span'], it['expected'], s)
            if fix:
                new = [float(x) for x in fix[0].split('-')]
                for o in it['owners']:
                    edits.setdefault(o[1], {}).setdefault(o[2], {})['wt' if o[3] == 'word' else 'et'] = new
                fixed.append(what + f' → {fix[0]} ({fix[1]:.0%}{fix[2]})')
                continue
        else:  # synthesised: say it again from kana and check that
            text = kana_only(it['expected'][0])
            path = tts_file(text, 0.9 if it['owners'][0][3] == 'word' else 1.0)
            s2 = score(it['expected'], ear.hear(load(CONTENT / path), 0, 999, accurate=True))
            if s2 >= 0.7 and s2 > s:
                for o in it['owners']:
                    if o[0] == 'dict':
                        dict_edits.setdefault(o[1], {}).setdefault(o[2], {})[o[3]] = path
                    else:
                        edits.setdefault(o[1], {}).setdefault(o[2], {})[o[3]] = path
                fixed.append(what + f' → synthesised from kana ({s2:.0%})')
                continue
        doubt.append(what)
    cache_p.write_text(json.dumps(heard, ensure_ascii=False), encoding='utf-8')
    # save the repairs
    for bj, by_n in edits.items():
        book = json.loads(bj.read_text(encoding='utf-8'))
        for g in book['groups']:
            for u in g['units']:
                for w in u.get('words') or []:
                    for field, val in by_n.get(w['n'], {}).items():
                        if field in ('wt', 'et'):
                            w[field] = val
                        else:
                            w.setdefault('audio', {})[field] = val
        bj.write_text(json.dumps(book, ensure_ascii=False), encoding='utf-8')
    for lv, by_id in dict_edits.items():
        path = CONTENT / f'{lv}.json'
        words = json.loads(path.read_text(encoding='utf-8'))
        for w in words:
            for field, val in by_id.get(w['id'], {}).items():
                w['audio'][field] = val
                if field == 'example':
                    w['audio'].pop('exampleApprox', None)
        path.write_text(json.dumps(words, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    report = WORK / 'report.txt'
    report.write_text(f'checked {len(items)} clips: {ok} right, {len(fixed)} repaired, {len(doubt)} doubtful\n\nREPAIRED\n'
                      + '\n'.join(fixed) + '\n\nDOUBTFUL — listen to them\n' + '\n'.join(doubt) + '\n', encoding='utf-8')
    print(f'{len(items)} clips: {ok} right, {len(fixed)} repaired, {len(doubt)} doubtful — {report}')


if __name__ == '__main__':
    main()
