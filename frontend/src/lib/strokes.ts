/**
 * Kanji writing check: how close a stroke drawn by the user is to the stroke of the kanji (KanjiVG data, a 109×109
 * box, tools/build_kanjivg.py). Each stroke is compared with the stroke that must come next — its shape, place,
 * size and direction — and gets a score 0…1. A stroke drawn backwards (bottom-to-top instead of top-to-bottom) loses
 * half of its score; a stroke too far from the expected one is not accepted (the user draws it again).
 */
export type Pt = [number, number];
export const BOX = 109;
const N = 32; // points per stroke after resampling

export interface KanjiStrokes { paths: string[]; points: Pt[][] }

const cache = new Map<string, Promise<KanjiStrokes | null>>();

/** Stroke paths of one kanji and their points (sampled along each SVG path in the browser). */
export function loadStrokes(kanji: string): Promise<KanjiStrokes | null> {
  const code = kanji.codePointAt(0)!.toString(16).padStart(5, '0');
  if (!cache.has(kanji)) {
    cache.set(kanji, fetch(`${import.meta.env.BASE_URL}content/kanjivg/${code}.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { s: string[] } | null) => (d ? { paths: d.s, points: d.s.map(samplePath) } : null))
      .catch(() => null));
  }
  return cache.get(kanji)!;
}

function samplePath(d: string): Pt[] {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  svg.appendChild(path);
  const len = path.getTotalLength();
  const out: Pt[] = [];
  for (let i = 0; i < N; i++) {
    const p = path.getPointAtLength((len * i) / (N - 1));
    out.push([p.x, p.y]);
  }
  return out;
}

/** The same stroke as N points evenly spaced along it. */
export function resample(pts: Pt[], n = N): Pt[] {
  if (pts.length < 2) return Array.from({ length: n }, () => pts[0] ?? [0, 0]);
  const seg: number[] = [0];
  for (let i = 1; i < pts.length; i++) seg.push(seg[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = seg[seg.length - 1] || 1;
  const out: Pt[] = [];
  let j = 1;
  for (let i = 0; i < n; i++) {
    const at = (total * i) / (n - 1);
    while (j < seg.length - 1 && seg[j] < at) j++;
    const t = (at - seg[j - 1]) / ((seg[j] - seg[j - 1]) || 1);
    out.push([pts[j - 1][0] + (pts[j][0] - pts[j - 1][0]) * t, pts[j - 1][1] + (pts[j][1] - pts[j - 1][1]) * t]);
  }
  return out;
}

const mean = (a: Pt[], b: Pt[]) => a.reduce((s, p, i) => s + Math.hypot(p[0] - b[i][0], p[1] - b[i][1]), 0) / a.length;
const length = (p: Pt[]) => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);

export interface StrokeResult { score: number; accepted: boolean; reversed: boolean }

/**
 * Compare a drawn stroke with the expected one. Place: the mean distance of the points (a quarter of the box away =
 * 0); shape: the same after both are moved onto each other (so a well-shaped stroke a little off place still counts
 * most); length: a dot for a long stroke is not it.
 */
export function compareStroke(drawn: Pt[], expected: Pt[]): StrokeResult {
  const a = resample(drawn), b = resample(expected);
  const fwd = mean(a, b), back = mean([...a].reverse(), b);
  const reversed = back < fwd * 0.6 && length(b) > 12; // drawn in the opposite direction (dots and tiny strokes do not count)
  const d = reversed ? back : fwd;
  const ca = a.reduce((s, p) => [s[0] + p[0] / N, s[1] + p[1] / N], [0, 0]);
  const cb = b.reduce((s, p) => [s[0] + p[0] / N, s[1] + p[1] / N], [0, 0]);
  const shift: Pt = [cb[0] - ca[0], cb[1] - ca[1]];
  const moved = (reversed ? [...a].reverse() : a).map((p) => [p[0] + shift[0], p[1] + shift[1]] as Pt);
  const shape = mean(moved, b);
  const lb = length(b), la = length(a);
  const place = Math.max(0, 1 - d / 27);
  // the shape is judged against the stroke's size: 3 units off is a lot for a tiny tick, nothing for a long line
  const form = Math.max(0, 1 - shape / Math.max(9, Math.min(18, lb * 0.4)));
  const size = lb < 8 ? 1 : Math.max(0, 1 - Math.abs(la - lb) / Math.max(lb, 1));
  let score = place * 0.45 + form * 0.4 + size * 0.15;
  if (reversed) score *= 0.5;
  return { score, accepted: place > 0.25 && form > 0.2 && size > 0.3, reversed };
}

/** Which stroke the drawing matches best: the expected one, or another not written yet (wrong stroke order). */
export function matchStroke(drawn: Pt[], strokes: Pt[][], next: number): StrokeResult & { wrongOrder: boolean } {
  const r = compareStroke(drawn, strokes[next]);
  const other = strokes.slice(next + 1).map((s) => compareStroke(drawn, s)).reduce((m, x) => Math.max(m, x.accepted ? x.score : 0), 0);
  const wrongOrder = other > r.score + 0.15;
  return { ...r, accepted: r.accepted && !wrongOrder, wrongOrder };
}

/** Final mark of a kanji, 0…100: the mean score of its strokes, minus 6 points for every stroke that had to be redrawn. */
export function kanjiScore(scores: number[], misses: number): number {
  if (!scores.length) return 0;
  const avg = scores.reduce((s, x) => s + x, 0) / scores.length;
  return Math.max(0, Math.min(100, Math.round(avg * 100 - misses * 6)));
}
