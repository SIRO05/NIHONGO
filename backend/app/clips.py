"""Exact pieces of audio, cut on the server with ffmpeg and kept: a word / example of a word book, a corrected clip,
a 聴解 question cut again across its neighbours. A browser asked to play a piece of a long mp3 (#t=s,e) seeks only
roughly in variable-bitrate files; a piece cut here starts and ends where it should."""
import hashlib
import subprocess
from pathlib import Path

from fastapi import HTTPException

MAX_SECONDS = 1800


def cut(files: list[Path], s: float, e: float, cache: Path) -> Path:
    """[s, e] seconds of the files played one after another (one file: of that file)."""
    if not files or not all(f.is_file() for f in files) or not 0 <= s < e or e - s > MAX_SECONDS:
        raise HTTPException(404, 'File not found')
    key = hashlib.sha1('|'.join(f.name for f in files).encode()).hexdigest()[:10] if len(files) > 1 else files[0].stem
    out = cache / f'{key}_{s:.2f}_{e:.2f}.mp3'
    newest = max(f.stat().st_mtime for f in files)
    if out.is_file() and out.stat().st_mtime >= newest:
        return out
    cache.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix('.part.mp3')
    if len(files) == 1:
        cmd = ['ffmpeg', '-v', 'error', '-y', '-ss', f'{s:.3f}', '-i', str(files[0]), '-t', f'{e - s:.3f}']
    else:  # joined: the seconds count from the start of the first file
        cmd = ['ffmpeg', '-v', 'error', '-y'] + [x for f in files for x in ('-i', str(f))] + [
            '-filter_complex', f"concat=n={len(files)}:v=0:a=1", '-ss', f'{s:.3f}', '-t', f'{e - s:.3f}']
    r = subprocess.run(cmd + ['-ac', '1', '-c:a', 'libmp3lame', '-b:a', '64k', str(tmp)], capture_output=True)
    if r.returncode or not tmp.is_file():
        raise HTTPException(500, 'Could not cut the clip')
    tmp.replace(out)
    return out


def sources(root: Path, path: str, ok) -> list[Path]:
    """«a/03-01.mp3» or «a/03-01.mp3+a/03-02.mp3» inside root; every part checked by `ok`."""
    parts = path.split('+')
    if not 0 < len(parts) <= 4 or not all(p.startswith('a/') and '..' not in p and ok(p) for p in parts):
        raise HTTPException(404, 'File not found')
    return [root / p for p in parts]
