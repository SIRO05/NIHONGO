import { unzipSync } from 'fflate';

/** Audio of an imported book: unpack zips, name tracks, find phrases (speech between pauses) in the browser. */
export const AUDIO_RE = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|webm)$/i;

/** Files from a picked list; zip archives (audio CDs are often shipped as zips) are unpacked. */
export async function expandFiles(files: File[]): Promise<File[]> {
  const out: File[] = [];
  for (const f of files) {
    if (!/\.zip$/i.test(f.name)) { out.push(f); continue; }
    const entries = unzipSync(new Uint8Array(await f.arrayBuffer()), {
      filter: (e) => !e.name.startsWith('__MACOSX') && (AUDIO_RE.test(e.name) || /\.pdf$/i.test(e.name)),
    });
    for (const [name, data] of Object.entries(entries)) {
      const base = name.split('/').pop()!;
      if (base.startsWith('.')) continue;
      out.push(new File([data], base, { type: /\.pdf$/i.test(base) ? 'application/pdf' : '' }));
    }
  }
  return out;
}

/** A stable, URL-safe track id from the file name: "CD1_03.mp3" → "1-03", "track05.mp3" → "05", "01-02 会話.mp3" → "01-02". */
export function trackId(name: string, index: number): string {
  // "N5Sample.mp3", "JLPT_N3_01.mp3": the level is not a track number
  // "CD1-005.mp3", "CD2_12": the first number is the disc, not the lesson — the id keeps "CD1-005"
  const cd = /^CD\s*(\d{1,2})\D+(\d{1,3})$/i.exec(name.replace(/\.[^.]+$/, '').trim());
  if (cd) return `CD${cd[1]}-${cd[2].padStart(3, '0')}`;
  const base = name.replace(/\.[^.]+$/, '').replace(/(^|[^A-Za-z])[NＮ][1-5](?![0-9])/g, '$1');
  const [a, b] = base.match(/\d+/g) ?? [];
  if (a && b && a.length <= 3 && b.length <= 3) return `${a.padStart(2, '0')}-${b.padStart(2, '0')}`;
  if (a && a.length <= 4) return a.padStart(2, '0');
  return String(index + 1).padStart(2, '0');
}

export function uniqueIds(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((n, i) => {
    let id = trackId(n, i);
    const k = seen.get(id) ?? 0;
    seen.set(id, k + 1);
    if (k) id = `${id}_${k + 1}`;
    return id;
  });
}

/**
 * Phrase boundaries by silence detection (same idea as ffmpeg silencedetect=-38dB:d=0.35 used for the built-in books).
 * Decodes at 8 kHz to keep memory low on phones; very long files are skipped (the player still works without phrases).
 */
export async function analyzeAudio(file: File): Promise<{ duration: number; segments: [number, number][] }> {
  if (file.size > 120 * 2 ** 20) return { duration: 0, segments: [] };
  const Ctx = window.OfflineAudioContext || (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  const rate = 8000;
  const buf = await new Ctx(1, rate, rate).decodeAudioData(await file.arrayBuffer());
  const data = buf.getChannelData(0);
  const win = Math.round(buf.sampleRate * 0.02); // 20 ms windows
  const thr = 10 ** (-38 / 20);
  const minSil = 0.35, total = buf.duration;
  const segs: [number, number][] = [];
  let silentSince: number | null = 0, speechStart: number | null = null;
  for (let i = 0; i < data.length; i += win) {
    let sum = 0;
    const end = Math.min(data.length, i + win);
    for (let j = i; j < end; j++) sum += data[j] * data[j];
    const loud = Math.sqrt(sum / (end - i)) > thr;
    const t = i / buf.sampleRate;
    if (loud) {
      if (speechStart === null) speechStart = t;
      silentSince = null;
    } else {
      if (silentSince === null) silentSince = t;
      if (speechStart !== null && t - silentSince >= minSil) {
        if (silentSince - speechStart > 0.25) segs.push([round(Math.max(0, speechStart - 0.08)), round(silentSince + 0.12)]);
        speechStart = null;
      }
    }
  }
  if (speechStart !== null && total - speechStart > 0.25) segs.push([round(Math.max(0, speechStart - 0.08)), round(total)]);
  return { duration: round(total), segments: segs };
}

const round = (x: number) => Math.round(x * 100) / 100;
