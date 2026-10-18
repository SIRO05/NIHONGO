import subprocess, re, json, sys, os
from concurrent.futures import ThreadPoolExecutor
def detect(path):
    out = subprocess.run(['ffmpeg', '-hide_banner', '-i', path, '-af', 'silencedetect=noise=-40dB:d=0.25', '-f', 'null', '-'],
                         capture_output=True, text=True).stderr
    st = [float(x) for x in re.findall(r'silence_start: ([\d.]+)', out)]
    en = [float(x) for x in re.findall(r'silence_end: ([\d.]+)', out)]
    dur = re.search(r'Duration: (\d+):(\d+):([\d.]+)', out); dur = int(dur[1]) * 3600 + int(dur[2]) * 60 + float(dur[3])
    title = re.search(r'title\s*: (.*)', out)
    return {'file': path, 'dur': dur, 'title': title[1].strip() if title else '', 'sil': list(zip(st, en + [dur] * (len(st) - len(en))))}
res = {}
for lv, d in [('N3', '/home/shiro/nihongo/N3 Tango 2000/N3 Tango 2000_CD'), ('N2', '/home/shiro/nihongo/N2 Tango 2500/N2 Tango 2500_CD')]:
    files = sorted(os.path.join(d, f) for f in os.listdir(d) if f.endswith('.mp3'))
    with ThreadPoolExecutor(12) as ex:
        res[lv] = list(ex.map(detect, files))
json.dump(res, open('silences.json', 'w'))
