/**
 * FSRS-4.5 spaced repetition scheduler (the algorithm used by modern Anki).
 * Memory is modelled by stability S (days until recall probability drops to 90 %) and difficulty D (1–10).
 * https://github.com/open-spaced-repetition/fsrs4anki/wiki/The-Algorithm
 */
export type Grade = 1 | 2 | 3 | 4; // Again, Hard, Good, Easy

export interface Schedule {
  due: number; // ms timestamp
  s: number; // stability, days
  d: number; // difficulty 1..10
  reps: number;
  lapses: number;
  last: number; // last review, ms
  state: 'new' | 'learning' | 'review' | 'relearning';
}

const W = [0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755];
const DECAY = -0.5;
const FACTOR = 19 / 81;
const RETENTION = 0.9;
const DAY = 86_400_000;
const MIN = 60_000;
const clampD = (d: number) => Math.min(10, Math.max(1, d));

export const newSchedule = (now = Date.now()): Schedule => ({ due: now, s: 0, d: 0, reps: 0, lapses: 0, last: 0, state: 'new' });

const initS = (g: Grade) => W[g - 1];
const initD = (g: Grade) => clampD(W[4] - (g - 3) * W[5]);
const retrievability = (elapsedDays: number, s: number) => Math.pow(1 + (FACTOR * elapsedDays) / s, DECAY);
const intervalDays = (s: number) => Math.max(1, Math.round((s / FACTOR) * (Math.pow(RETENTION, 1 / DECAY) - 1)));

function nextD(d: number, g: Grade) {
  const d2 = d - W[6] * (g - 3);
  return clampD(W[7] * initD(4) + (1 - W[7]) * d2);
}
function recallS(d: number, s: number, r: number, g: Grade) {
  const hard = g === 2 ? W[15] : 1;
  const easy = g === 4 ? W[16] : 1;
  return s * (1 + Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * hard * easy);
}
function forgetS(d: number, s: number, r: number) {
  return Math.min(s, W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r)));
}

/** Apply a grade and return the new schedule. */
export function review(card: Schedule, g: Grade, now = Date.now()): Schedule {
  let { s, d, lapses } = card;
  if (card.state === 'new') {
    s = initS(g);
    d = initD(g);
  } else {
    const elapsed = Math.max(0, (now - card.last) / DAY);
    const r = retrievability(elapsed, s);
    d = nextD(d, g);
    s = g === 1 ? forgetS(card.d, s, r) : recallS(card.d, s, r, g);
  }
  if (g === 1) {
    if (card.state === 'review') lapses += 1;
    return { s, d, lapses, reps: card.reps + 1, last: now, state: card.state === 'new' ? 'learning' : 'relearning', due: now + MIN };
  }
  if ((card.state === 'new' || card.state === 'learning' || card.state === 'relearning') && g === 2) {
    return { s, d, lapses, reps: card.reps + 1, last: now, state: 'learning', due: now + 10 * MIN };
  }
  return { s, d, lapses, reps: card.reps + 1, last: now, state: 'review', due: now + intervalDays(s) * DAY };
}

/** Human-readable preview of the next interval for each grade (for the buttons). */
export function previewIntervals(card: Schedule, now = Date.now()): Record<Grade, number> {
  return { 1: review(card, 1, now).due - now, 2: review(card, 2, now).due - now, 3: review(card, 3, now).due - now, 4: review(card, 4, now).due - now };
}

export function formatInterval(ms: number, u: { m: string; h: string; d: string; mo: string }) {
  if (ms < 3_600_000) return `${Math.max(1, Math.round(ms / MIN))} ${u.m}`;
  if (ms < DAY) return `${Math.round(ms / 3_600_000)} ${u.h}`;
  const days = Math.round(ms / DAY);
  return days < 31 ? `${days} ${u.d}` : `${(days / 30).toFixed(1)} ${u.mo}`;
}
