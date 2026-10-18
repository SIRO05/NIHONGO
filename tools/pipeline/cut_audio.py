import json, subprocess, os, sys
from concurrent.futures import ThreadPoolExecutor
m = json.load(open('audio_map.json'))
out_root = sys.argv[1]
jobs = []
for lv, d in m.items():
    os.makedirs(f'{out_root}/{lv}', exist_ok=True)
    for num, v in d.items():
        for kind in ('w', 'e'):
            s, e = v[kind]
            s = max(0, s - 0.08); e = e + 0.15
            jobs.append((v['track'], s, e, f'{out_root}/{lv}/{int(num):04d}_{kind}.mp3'))
def run(j):
    src, s, e, dst = j
    if os.path.exists(dst): return
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{s:.3f}', '-to', f'{e:.3f}', '-i', src, '-map', '0:a', '-ac', '1',
                    '-ar', '24000', '-c:a', 'libmp3lame', '-b:a', '48k', dst], check=True)
with ThreadPoolExecutor(12) as ex: list(ex.map(run, jobs))
print(len(jobs))
