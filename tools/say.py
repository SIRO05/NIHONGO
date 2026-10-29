"""Synthesise one word / sentence (the same voice as tools/build_tts.py: VOICEVOX when installed, else Open JTalk) —
the «🤖 Синтез» button of the sound editor. The written form is read when the synthesiser reads it as the kana given,
otherwise the kana. The VOICEVOX engine is started once and kept running for the next requests.

    .work/venv/bin/python -I tools/say.py TEXT KANA OUT.mp3        → prints what was read
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_tts  # noqa: E402
import voicevox  # noqa: E402
from build_tts import choose, encode, synth  # noqa: E402


def main():
    text, kana, out = sys.argv[1], sys.argv[2], Path(sys.argv[3])
    if voicevox.start(keep=True):
        build_tts.use_voicevox()
    say, _exact = choose(text, kana)
    say = say or kana or text
    pcm, sr = synth(say, 0.9)
    encode(pcm, sr, out)
    print(say)


if __name__ == '__main__':
    main()
