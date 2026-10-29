"""Audio for every word and example of the free vocabulary — speech synthesis, offline, no recordings needed:
VOICEVOX (natural voice, tools/voicevox.py) when it is installed in .work/voicevox, otherwise Open JTalk.

    .work/tts-venv/bin/python -I tools/build_tts.py            # after tools/build_vocab.py (it calls this by itself)
    .work/tts-venv/bin/python -I tools/build_tts.py --sample 10   # only the first 10 words of each level (try the voice)

One-time setup (no sudo; ~60 MB):  python3 -m venv .work/tts-venv && .work/tts-venv/bin/pip install pyopenjtalk-plus==0.4.1.post9
Termux cannot build it — make the audio on a computer and copy frontend/public/content/audio/tts to the phone.

Readings are never guessed. For each word the synthesizer's own reading of the written form (私 → ワタシ) is compared with
the dictionary reading; only if they are the same is the written form spoken (natural pitch accent), otherwise the kana
reading is spoken. Examples work the same way with the kana reading made by build_vocab.py; an example without a known
reading is spoken from kanji and marked approximate (≈ on the site). Words whose kana itself is read differently are
reported and keep the device voice.

VOICEVOX: the voice tools/voicevox.py WORD (credit «VOICEVOX:<name>», written to CREDITS.txt). VOICEVOX reads a word
by its own dictionary: its reading of the written form is compared with its reading of the dictionary kana, the same rule.
Open JTalk: voice "Mei" (Nagoya Institute of Technology, CC BY 3.0), pyopenjtalk (BSD / MIT), NAIST-jdic (BSD).
    --engine openjtalk    keep Open JTalk even when VOICEVOX is installed
Files are cached by text in .work/tts-cache, so running it again only makes what changed.
"""
import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pyopenjtalk

sys.path.insert(0, str(Path(__file__).resolve().parent))
import voicevox as vv  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'frontend' / 'public' / 'content'
CACHE = ROOT / '.work' / 'tts-cache'
VOICE = 'mei_normal-v1'  # part of the cache key: change it when the voice or settings change
VV = None  # the VOICEVOX voice when it is used (set by use_voicevox)
PUNCT = re.compile(r'[\s、。，．,.！？!?「」『』（）()…・〜～：:;；"\'“”]')


def kata(s: str) -> str:
    return ''.join(chr(ord(c) + 0x60) if 'ぁ' <= c <= 'ゖ' else c for c in s)


def reading_of(text: str) -> str:
    """How Open JTalk will read `text`, in katakana (the reading, not the pronunciation: は stays ハ)."""
    return ''.join(n['read'] for n in pyopenjtalk.run_frontend(text) if n['read'] != '、')


def same(text: str, kana: str) -> bool:
    """Is `text` read exactly as `kana`? Digits in the kana (１５ふん) are read the same way in both, so both are
    passed through Open JTalk; pure kana stays as it is."""
    want = kata(kana) if re.fullmatch(r'[ぁ-ゟァ-ヿ]+', PUNCT.sub('', kana)) else reading_of(kana)
    return PUNCT.sub('', kata(reading_of(text))) == PUNCT.sub('', want)


def use_voicevox(voice=vv.WORD) -> bool:
    """Speak with VOICEVOX from now on (starts the engine); False when it is not installed."""
    global VV, VOICE
    if not vv.start():
        return False
    VV, VOICE = voice, f'vv-{voice[0]}-{voice[1]}-v1'
    vv.style_id(voice)
    return True


def sound(kana: str) -> str:
    """Katakana as it sounds, the same way for both sides: long vowels written out (トー → トオ), エイ → エエ, オウ → オオ."""
    out = ''
    for c in PUNCT.sub('', kana).replace('’', ''):
        v = VOWEL.get(out[-1:])
        out += v if c == 'ー' and v else 'エ' if c == 'イ' and v == 'エ' else 'オ' if c == 'ウ' and v == 'オ' else c
    return out


def pron(text: str) -> str:
    """How Open JTalk pronounces `text` (particles は/へ/を as ワ/エ/オ), see sound()."""
    return sound(''.join(n['pron'] for n in pyopenjtalk.run_frontend(text)))


VOWEL = {c: v for v, row in (('ア', 'アカガサザタダナハバパマヤャラワァ'), ('イ', 'イキギシジチヂニヒビピミリィ'),
                             ('ウ', 'ウクグスズツヅヌフブプムユュルゥヴ'), ('エ', 'エケゲセゼテデネヘベペメレェ'),
                             ('オ', 'オコゴソゾトドノホボポモヨョロヲォ')) for c in row}


def key(kana: str) -> str:
    """Compare readings without the particles は/へ/を: kana written as in the book has ハ/ヘ/ヲ where one says ワ/エ/オ."""
    return kana.translate(PARTICLE)


PARTICLE = str.maketrans('ワエヲ', 'ハヘオ')


def vv_reads(text: str) -> tuple[str, dict]:
    q = vv.query(text, VV)
    return sound(vv.reading(q)), q


def choose(written: str, kana: str) -> tuple[str | None, bool]:
    """(text to speak, exact). Written form when its reading is right, else the kana; None when even kana fails."""
    if VV:
        if not kana:
            return written, False
        want = key(pron(kana))
        if key(vv_reads(written)[0]) == want:
            return written, True
        if key(vv_reads(kana)[0]) == want and not re.search(r'[はへを]', kana[1:]):  # kana with particles: misread
            return kana, True
        return None, False
    if kana and same(written, kana):
        return written, True
    if kana and same(kana, kana):
        return kana, True
    return (written, False) if not kana else (None, False)


def synth(text: str, speed: float):
    """Text → 16-bit PCM; a short silence at both ends so phones do not cut the start."""
    if VV:
        return vv.synth(text, VV, speed=speed)
    x, sr = pyopenjtalk.tts(text, speed=speed)
    pad = np.zeros(int(sr * 0.12))
    return np.clip(np.concatenate([pad, x, pad]), -32768, 32767).astype(np.int16).tobytes(), sr


def encode(pcm: bytes, sr: int, dst: Path):
    """PCM → mp3 (mono 24 kHz, 40 kbit/s)."""
    tmp = dst.with_suffix('.part.mp3')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(sr), '-ac', '1', '-i', '-',
                    '-ar', '24000', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '40k', str(tmp)], input=pcm, check=True)
    tmp.replace(dst)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--sample', type=int, default=0, help='only the first N words of each level')
    ap.add_argument('--jobs', type=int, default=6)
    ap.add_argument('--engine', choices=('auto', 'voicevox', 'openjtalk'), default='auto',
                    help='auto = VOICEVOX when installed (tools/voicevox.py), else Open JTalk')
    args = ap.parse_args()
    if args.engine != 'openjtalk' and not use_voicevox() and args.engine == 'voicevox':
        sys.exit('VOICEVOX is not installed: see the setup at the top of tools/voicevox.py')
    print(f'voice: {"VOICEVOX " + "/".join(VV) if VV else "Open JTalk (Mei)"}', flush=True)
    if not shutil.which('ffmpeg'):
        sys.exit('ffmpeg is needed (sudo apt install ffmpeg / pkg install ffmpeg)')
    t0 = time.time()
    CACHE.mkdir(parents=True, exist_ok=True)
    adir = OUT / 'audio' / 'tts'
    adir.mkdir(parents=True, exist_ok=True)
    levels = json.loads((OUT / 'levels.json').read_text(encoding='utf-8'))
    levels = levels['levels'] if isinstance(levels, dict) else levels
    jobs, report, problems = {}, [], []  # cache name → (text, speed)
    data = {}
    for lv in levels:
        path = OUT / f'{lv["id"]}.json'
        raw = json.loads(path.read_text(encoding='utf-8'))
        words = raw['words'] if isinstance(raw, dict) else raw
        data[lv['id']] = (path, raw, words)
        c = {'n': 0, 'w': 0, 'e': 0, 'ex': 0, 'eexact': 0}
        for w in words[:args.sample or None]:
            c['n'] += 1
            say, exact = choose(w['word'], w['reading'])
            if say and exact and not w['audio'].get('word', '').startswith('audio/tatoeba'):
                name = hashlib.sha1(f'{VOICE}|0.9|{say}'.encode()).hexdigest()[:20]
                jobs[name] = (say, 0.9)
                w['audio']['word'] = f'audio/tts/{name}.mp3'
                c['w'] += 1
            elif not say:
                w['audio']['word'] = ''  # the device voice reads the kana
                problems.append(f'{w["id"]}\t{w["word"]}\t{w["reading"]}\tthe synthesiser does not read the kana as written')
            if w['ex']['ja'] and not w['audio'].get('example', '').startswith('audio/tatoeba'):
                c['ex'] += 1
                say, exact = choose(w['ex']['ja'], w['ex'].get('kana', ''))
                if not say:  # the kana reading did not pass the check: read the sentence itself, marked ≈
                    say, exact = w['ex']['ja'], False
                name = hashlib.sha1(f'{VOICE}|1.0|{say}'.encode()).hexdigest()[:20]
                jobs[name] = (say, 1.0)
                w['audio']['example'] = f'audio/tts/{name}.mp3'
                w['audio'].pop('exampleApprox', None)
                if exact:
                    c['eexact'] += 1
                else:
                    w['audio']['exampleApprox'] = True
        report.append((lv['id'], c))

    todo = [(n, t, s) for n, (t, s) in jobs.items() if not (CACHE / f'{n}.mp3').exists()]
    print(f'{len(jobs)} clips, {len(todo)} new', flush=True)
    done = 0

    # Open JTalk is not safe to run in parallel (it crashes in threads and in worker processes) and VOICEVOX uses all
    # cores for one clip: synthesis runs here, one clip after another; only the mp3 encoding (ffmpeg) runs in parallel
    with ThreadPoolExecutor(args.jobs) as ex:
        pending = []
        for n, text, speed in todo:
            pcm, sr = synth(text, speed)
            pending.append(ex.submit(encode, pcm, sr, CACHE / f'{n}.mp3'))
            done += 1
            if done % 500 == 0:
                print(f'  {done}/{len(todo)}  ({time.time() - t0:.0f}s)', flush=True)
        for f in pending:
            f.result()
    # publish: the content folder holds exactly the clips in use (hard links to the cache, no extra disk space)
    keep = {f'{n}.mp3' for n in jobs}
    for f in adir.glob('*.mp3'):
        if f.name not in keep:
            f.unlink()
    for name in keep:
        dst = adir / name
        if not dst.exists():
            try:
                dst.hardlink_to(CACHE / name)
            except OSError:
                shutil.copy2(CACHE / name, dst)
    (adir / 'CREDITS.txt').write_text(
        (f'Speech synthesis: {vv.credit(VV)} — VOICEVOX engine (LGPL-3.0), https://voicevox.hiroshiba.jp/\n'
         f'Terms of the voice: https://voicevox.hiroshiba.jp/term/\n' if VV else
         'Speech synthesis: Open JTalk (Modified BSD) via pyopenjtalk-plus (MIT), dictionary NAIST-jdic (BSD),\n'
         'HTS voice "Mei" (c) Nagoya Institute of Technology, CC BY 3.0 — https://creativecommons.org/licenses/by/3.0/\n'),
        encoding='utf-8')
    for path, raw, _ in data.values():
        tmp = path.with_suffix('.tmp')
        tmp.write_text(json.dumps(raw, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        tmp.replace(path)
    if problems:
        (ROOT / '.work' / 'tts_problems.tsv').write_text('\n'.join(problems) + '\n', encoding='utf-8')

    print('\n══════ Озвучка / audio ══════')
    print(f'{"level":6} {"words":>6} {"word audio":>11} {"examples":>9} {"ex. exact":>10}')
    for lv, c in report:
        print(f'{lv:6} {c["n"]:6} {100 * c["w"] / max(1, c["n"]):10.0f}% {c["ex"]:9} {100 * c["eexact"] / max(1, c["ex"]):9.0f}%')
    size = sum(f.stat().st_size for f in adir.glob('*.mp3')) / 2**20
    print(f'files: {len(keep)}, {size:.0f} MB in {adir}')
    if problems:
        print(f'{len(problems)} words keep the device voice (their kana is read differently): .work/tts_problems.tsv')
    print(f'Готово / done ({time.time() - t0:.0f}s)')


if __name__ == '__main__':
    main()
