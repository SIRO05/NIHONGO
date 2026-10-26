"""Synthesise one word / sentence (Open JTalk, the same voice as tools/build_tts.py) — the «🤖 Синтез» button of the
sound editor. The written form is read when the synthesiser reads it as the kana given, otherwise the kana.

    .work/venv/bin/python -I tools/say.py TEXT KANA OUT.mp3        → prints what was read
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_tts import choose, encode, synth  # noqa: E402


def main():
    text, kana, out = sys.argv[1], sys.argv[2], Path(sys.argv[3])
    say, _exact = choose(text, kana)
    say = say or kana or text
    pcm, sr = synth(say, 0.9)
    encode(pcm, sr, out)
    print(say)


if __name__ == '__main__':
    main()
