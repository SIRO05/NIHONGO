"""Audio for a book that has none (総まとめ 文法/読解, 新完全マスター…): every lesson's Japanese sentences, spoken by speech
synthesis (Open JTalk, voice "Mei" — the same as the dictionary's audio).

    .work/tts-venv/bin/python -I tools/tts_book.py my-d7f53e5c [my-…]
    .work/tts-venv/bin/python -I tools/tts_book.py --all      # every imported book without audio
    … --redo        lessons voiced by synthesis before are voiced again

The sentences come from the book's text (the PDF's, or the recognised text of a scan, ocr.json): lines with Japanese
in them, joined where a sentence goes on to the next line; furigana, numbers, English and Chinese lines are left out.
One track per lesson ("🤖 AI-01"), one phrase per sentence (the player's phrase-by-phrase and dictation modes work),
the sentences are the track's script. Synthesised speech can misread a kanji now and then: the track is marked as
synthesised. Lessons that already have audio are not touched.
"""
import json
import re
import sqlite3
import subprocess
import sys
from pathlib import Path

import numpy as np
import pyopenjtalk

ROOT = Path(__file__).resolve().parent.parent
BOOKS = ROOT / 'backend' / 'data' / 'books'
DB = ROOT / 'backend' / 'nihongo.db'
KANA = re.compile(r'[ぁ-ゟァ-ヿ]')
JP = re.compile(r'[ぁ-ゟァ-ヿ一-鿿々ー、。「」『』？！・（）0-9０-９]')
END = re.compile(r'[。？！」』]$')


def page_lines(d: Path) -> list[list[str]]:
    text = json.loads((d / 'text.json').read_text(encoding='utf-8')) if (d / 'text.json').is_file() else []
    if sum(1 for t in text if len(t) >= 20) >= max(1, len(text) * 0.3):
        return [t.split('\n') for t in text]
    if not (d / 'ocr.json').is_file():
        return []
    out = []
    for p in json.loads((d / 'ocr.json').read_text(encoding='utf-8'))['pages']:
        hs = sorted(l[3] for l in p) or [0]
        body = hs[len(hs) // 2]
        # reading order (top to bottom, left to right); furigana (small kana) left out
        out.append([l[4] for l in sorted(p, key=lambda l: (round(l[1] / max(1, body)), l[0])) if not (l[3] < body * 0.75 and re.fullmatch(r'[ぁ-ゟ\s]+', l[4]))])
    return out


# not a sentence of the book's text: running heads, explanations of a grammar form, answer keys
NOT_TEXT = re.compile(r'実力養成編|第\s*\d+\s*部|第\s*\d+\s*週|\d+\s*日目|[～~＋+⇒→＝=]|につく|に続く|を表す|が来る|言い方|形容詞|動詞|名詞|'
                      r'選びなさい|答えなさい|入れなさい|書きなさい|正解|解答|解説|例題|練習\s*\d|問題\s*\d|問い|ウォーミングアップ')
# an exercise (a blank 「（　）」 or the choices a / b / c) or a line of the Chinese translation
EXERCISE = re.compile(r'なさい。|^[：:←→]|をつけ(ておこう|なさい)|[()（）]|(^|[^A-Za-z])[a-dA-D](?=[ぁ-ヿ一-鿿])|、。|に、。|^[。、]|[★☆]')
ZH = re.compile(r'[们么这说时候个们吗呢为与从对给让还过请问]')
FURIGANA = re.compile(r'[ぁ-ゖー\s0-9A-Za-z]+')  # a line of readings only (furigana run together by the recognition)


def clean(t: str) -> str:
    t = re.sub(r'^[\s・●■◆□*＊]+', '', t)
    t = re.sub(r'(?<![ァ-ヿ])ー(?=[一-鿿])', '一', t)  # 「ー口」: the kanji 一 read as a long-vowel mark
    return t.strip()


def sentences(lines: list[str]) -> list[str]:
    """Japanese sentences of a page: a line goes on until 。？！ (OCR cuts long sentences into lines)."""
    out, cur = [], ''
    for raw in lines:
        t = clean(re.sub(r'^[\s①-⑳❶-❿\d０-９]+[.．、)）]?\s*', '', raw.strip()))  # item numbers
        jp = len(JP.findall(t))
        if FURIGANA.fullmatch(t) and not re.search(r'[。、？！]', t):
            continue  # readings over the kanji: not part of the sentence
        if not t or not KANA.search(t) or jp < len(t) * 0.8 or len(t) < 4 or NOT_TEXT.search(t):
            if cur and END.search(cur):
                out.append(cur)
            cur = ''
            continue
        cur += t
        if END.search(cur) or len(cur) > 90:
            out.append(cur)
            cur = ''
    if cur and len(cur) >= 8 and END.search(cur):
        out.append(cur)
    clean_out = []
    for s in out:
        s = re.sub(r'[（(][^）)]{0,12}[）)]', '', s).strip()  # (N), (例), readings in brackets
        # a sentence: ends like one, has kanji or katakana, is not mostly a reading run into it
        if 8 <= len(s) <= 120 and END.search(s) and re.search(r'[一-鿿ァ-ヺ]', s) and s not in clean_out \
                and not re.match(r'[ぁ-ゖ]{6,}[0-9A-Za-z]', s) and not EXERCISE.search(s) and not ZH.search(s) \
                and not re.match(r'[ぁ-ゖ]', s[:1]) and len(s) >= 10:
            clean_out.append(s)
    return clean_out


def speak(text: str):
    x, sr = pyopenjtalk.tts(text)
    return x, sr


def book_audio(book_id: str, redo: bool = False):
    d = BOOKS / book_id
    book = json.loads((d / 'book.json').read_text(encoding='utf-8'))
    pages = page_lines(d)
    if not pages:
        print(f'{book_id}: no text (recognise the pages first: tools/refresh_book.py {book_id} --lessons)')
        return
    (d / 'a').mkdir(exist_ok=True)
    made = 0
    for g in book['groups']:
        for u in g['units']:
            if redo and u.get('tracks') and all(t.get('kind') == 'tts' for t in u['tracks']):
                u['tracks'] = []
            if u.get('tracks') or not re.fullmatch(r'U\d+', u['id']):
                continue
            sents = [s for p in range(u['pages'][0], u['pages'][1] + 1) for s in sentences(pages[p - 1] if p <= len(pages) else [])]
            sents = sents[:60]  # a lesson's worth (≤ ~6 minutes)
            if len(sents) < 2:
                continue
            pcm, segs, t, sr = [], [], 0.0, 48000
            for s in sents:
                x, sr = speak(s)
                pad = np.zeros(int(sr * 0.7))
                segs.append([round(t, 2), round(t + len(x) / sr, 2)])
                pcm += [x, pad]
                t += (len(x) + len(pad)) / sr
            audio = np.clip(np.concatenate(pcm), -32768, 32767).astype(np.int16).tobytes()
            name = f'ai-{u["id"]}.mp3'
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(sr), '-ac', '1', '-i', '-', '-ar', '24000',
                            '-c:a', 'libmp3lame', '-b:a', '48k', str(d / 'a' / name)], input=audio, check=True)
            num = re.sub(r'\D', '', u['id'])
            u['tracks'] = [{'id': f'AI-{num}', 'file': f'a/{name}', 'kind': 'tts', 'tag': '🤖 синтез речи (Open JTalk)',
                            'lesson': int(num or 0), 'duration': round(t, 2), 'segments': segs, 'page': u['pages'][0],
                            'script': '\n'.join(sents)}]
            if 'listening' not in u['skills']:
                u['skills'] = u['skills'] + ['listening']
            made += 1
    (d / 'book.json').write_text(json.dumps(book, ensure_ascii=False), encoding='utf-8')
    units = [u for g in book['groups'] for u in g['units']]
    db = sqlite3.connect(DB)
    meta = json.loads(db.execute('select meta from imported_books where id=?', (book_id,)).fetchone()[0] or '{}')
    meta['tracks'] = len({t['id'] for u in units for t in u.get('tracks') or []})
    size = sum(f.stat().st_size for f in d.rglob('*') if f.is_file())
    db.execute('update imported_books set meta=?, size_bytes=? where id=?', (json.dumps(meta, ensure_ascii=False), size, book_id))
    db.commit()
    print(f'{book_id} «{book.get("title")}»: {made} lessons voiced', flush=True)


def main():
    redo = '--redo' in sys.argv  # lessons voiced before are voiced again (after the text was improved)
    ids = [a for a in sys.argv[1:] if a != '--redo']
    if ids == ['--all']:
        db = sqlite3.connect(DB)
        ids = [i for i, m in db.execute('select id, meta from imported_books') if not json.loads(m or '{}').get('tracks')]
    for i in ids:
        book_audio(i, redo)


if __name__ == '__main__':
    main()
