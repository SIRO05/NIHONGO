import json, sys, os, re, difflib
from faster_whisper import WhisperModel
import pykakasi, subprocess, numpy as np
def load(f):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-f', 's16le', '-ac', '1', '-ar', '16000', '-'], capture_output=True).stdout
    return np.frombuffer(raw, np.int16).astype(np.float32) / 32768
kks = pykakasi.kakasi()
def hira(s): return ''.join(x['hira'] for x in kks.convert(s))
def norm(s): return re.sub(r'[^぀-ゟ゠-ヿー]', '', hira(s).replace('ー', ''))
c = json.load(open('cards.json'))
model = WhisperModel(sys.argv[1], device='cpu', compute_type='int8', cpu_threads=12)
res = {}
for lv in ['N3', 'N2']:
    for x in c[lv]:
        f = f'clips/{lv}/{x["num"]:04d}_w.mp3'
        segs, _ = model.transcribe(load(f), language='ja', beam_size=1, vad_filter=False, initial_prompt=None)
        t = ''.join(s.text for s in segs)
        reading = re.sub(r'（.*?）', '', x['reading'])
        sc = max(difflib.SequenceMatcher(None, norm(reading), norm(t)).ratio(),
                 difflib.SequenceMatcher(None, norm(x['front']), norm(t)).ratio())
        res[f"{lv}-{x['num']}"] = [t, round(sc, 2)]
    print(lv, 'done', flush=True)
json.dump(res, open('asr.json', 'w'), ensure_ascii=False)
bad = [(k, v) for k, v in res.items() if v[1] < 0.5]
print('low', len(bad))
