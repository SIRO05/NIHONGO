"""VOICEVOX — natural Japanese speech synthesis, offline (the engine runs on this computer, no internet needed).

One-time setup (~1.9 GB, Linux x64 CPU build; other systems: https://github.com/VOICEVOX/voicevox_engine/releases):
    mkdir -p .work/voicevox && cd .work/voicevox
    curl -L -o engine.vvpp https://github.com/VOICEVOX/voicevox_engine/releases/download/0.26.0/voicevox_engine-linux-cpu-x64-0.26.0.vvpp
    python3 -c "import zipfile; zipfile.ZipFile('engine.vvpp').extractall('engine')" && chmod +x engine/run && rm engine.vvpp

The tools that speak (build_tts.py, jlpt_samples.py, say.py, tts_book.py) start the engine by themselves when it is
installed and stop it when they are done; without it they use Open JTalk as before.

    .work/venv/bin/python -I tools/voicevox.py voices            # every voice and style with its id
    .work/venv/bin/python -I tools/voicevox.py say 'こんにちは' out.mp3 [voice]

Licence: the engine is LGPL-3.0; every voice has its own terms (all allow free and commercial use with a credit).
The credit «VOICEVOX:<voice name>» must be shown wherever the audio is used: CREDITS.txt next to the files and the
«О проекте» page (frontend/src/pages/MiscPages.tsx). Terms: https://voicevox.hiroshiba.jp/term/
"""
import atexit
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENGINE = ROOT / '.work' / 'voicevox' / 'engine'
PORT = int(os.environ.get('VOICEVOX_PORT', '50121'))  # not the default 50021: a VOICEVOX app may be running too
URL = f'http://127.0.0.1:{PORT}'

# The voices used (character name, style). The site credits them; change here and the cache key changes too.
# Chosen by a test: 25 dictionary sentences spoken by each voice and recognised by faster-whisper — the fewest errors
# among the voices whose terms allow any use with the credit (No.7 is non-commercial only, 青山龍星 asks companies first).
WORD = ('九州そら', 'ノーマル')       # words and examples of the dictionary (3.4 % errors)
NARRATOR = ('九州そら', 'ノーマル')   # JLPT listening: the narrator and the options
WOMAN = ('WhiteCUL', 'ノーマル')      # JLPT listening: women (3.9 %)
WOMAN2 = ('小夜/SAYO', 'ノーマル')    # (4.5 %)
MAN = ('剣崎雌雄', 'ノーマル')        # JLPT listening: men (4.5 %)
MAN2 = ('玄野武宏', 'ノーマル')       # (5.3 %)

_proc = None
_ids: dict[tuple[str, str], int] = {}


def installed() -> bool:
    return (ENGINE / 'run').is_file()


def _get(path: str, timeout=5):
    with urllib.request.urlopen(URL + path, timeout=timeout) as r:
        return r.read()


def _post(path: str, params: dict, body: bytes | None = None, timeout=120):
    for attempt in range(2):
        req = urllib.request.Request(f'{URL}{path}?{urllib.parse.urlencode(params)}', data=body or b'', method='POST',
                                     headers={'Content-Type': 'application/json'})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except urllib.error.URLError as e:  # the engine was stopped (by another program that had started it)
            if attempt or not isinstance(e.reason, ConnectionRefusedError) or not start():
                raise


def running() -> bool:
    try:
        _get('/version', timeout=2)
        return True
    except OSError:
        return False


def start(threads: int = 0, keep: bool = False) -> bool:
    """Start the engine if it is installed and not running yet; True when it answers. It is stopped when this program
    ends, unless `keep` (the site's «Синтез» button: the next request is answered at once)."""
    global _proc
    if running():
        return True
    if not installed():
        return False
    log = (ROOT / '.work' / 'voicevox' / 'engine.log').open('w')
    _proc = subprocess.Popen([str(ENGINE / 'run'), '--host', '127.0.0.1', '--port', str(PORT),
                              '--cpu_num_threads', str(threads or os.cpu_count() or 4)],
                             cwd=ENGINE, stdout=log, stderr=subprocess.STDOUT, start_new_session=keep)
    if not keep:
        atexit.register(stop)
    for _ in range(240):
        if running():
            return True
        if _proc.poll() is not None:
            break
        time.sleep(0.5)
    stop()
    print('VOICEVOX did not start, see .work/voicevox/engine.log', file=sys.stderr)
    return False


def stop():
    global _proc
    if _proc and _proc.poll() is None:
        _proc.terminate()
        try:
            _proc.wait(10)
        except subprocess.TimeoutExpired:
            _proc.kill()
    _proc = None


def speakers() -> list[dict]:
    return json.loads(_get('/speakers', timeout=30))


def style_id(voice: tuple[str, str]) -> int:
    if not _ids:
        for sp in speakers():
            for st in sp['styles']:
                _ids[(sp['name'], st['name'])] = st['id']
    if voice not in _ids:
        sys.exit(f'VOICEVOX has no voice {voice[0]} / {voice[1]}: see `tools/voicevox.py voices`')
    return _ids[voice]


def credit(*voices: tuple[str, str]) -> str:
    return ', '.join(dict.fromkeys(f'VOICEVOX:{v[0]}' for v in voices))


def query(text: str, voice: tuple[str, str]) -> dict:
    return json.loads(_post('/audio_query', {'text': text, 'speaker': style_id(voice)}))


def reading(q: dict) -> str:
    """What the engine will say, in katakana as pronounced (は → ワ, long vowels as ー)."""
    return ''.join(m['text'] for p in q['accent_phrases'] for m in p['moras'] + ([p['pause_mora']] if p.get('pause_mora') else [])
                   if m['text'] != '、')


def synth(text: str, voice: tuple[str, str], speed=1.0, pitch=0.0, pre=0.12, post=0.12, q: dict | None = None):
    """Text → (16-bit mono PCM, sample rate)."""
    q = q or query(text, voice)
    q.update(speedScale=speed, pitchScale=pitch, prePhonemeLength=pre, postPhonemeLength=post,
             outputSamplingRate=24000, outputStereo=False)
    wav = _post('/synthesis', {'speaker': style_id(voice)}, json.dumps(q).encode())
    return _pcm(wav), 24000


def _pcm(wav: bytes) -> bytes:
    """The data chunk of a WAV file."""
    i = 12
    while i + 8 <= len(wav):
        size = int.from_bytes(wav[i + 4:i + 8], 'little')
        if wav[i:i + 4] == b'data':
            return wav[i + 8:i + 8 + size]
        i += 8 + size
    raise ValueError('bad WAV from VOICEVOX')


def to_mp3(pcm: bytes, sr: int, dst: Path, kbps=40):
    tmp = dst.with_suffix('.part.mp3')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(sr), '-ac', '1', '-i', '-',
                    '-ar', '24000', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', str(tmp)], input=pcm, check=True)
    tmp.replace(dst)


def main():
    if len(sys.argv) < 2 or sys.argv[1] not in ('voices', 'say'):
        sys.exit(__doc__)
    if not start():
        sys.exit('VOICEVOX is not installed: see the setup at the top of tools/voicevox.py')
    if sys.argv[1] == 'voices':
        for sp in speakers():
            print(sp['name'], ' | '.join(f'{st["name"]}={st["id"]}' for st in sp['styles']))
    else:
        text, out = sys.argv[2], Path(sys.argv[3])
        voice = tuple(re.split(r'[/:]', sys.argv[4], maxsplit=1)) if len(sys.argv) > 4 else WORD
        pcm, sr = synth(text, voice)
        to_mp3(pcm, sr, out)
        print(reading(query(text, voice)))


if __name__ == '__main__':
    main()
