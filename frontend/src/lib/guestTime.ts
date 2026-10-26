import { api } from '@/lib/api';
import { readJSON, writeJSON } from '@/lib/storage';
import type { Overview, TimeSummary } from '@/lib/types';

/**
 * Study time of a guest (not signed in): kept in this browser, by day / activity / scope — the same rows the server
 * keeps for an account. When the guest signs up or logs in, the rows go to the account (POST /time/import).
 */
interface Row { day: string; activity: string; scope: string; seconds: number }
const KEY = 'nihongo-guest-time';

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const rows = () => readJSON<Row[]>(KEY, []);

export function addGuestTime(activity: string, scope: string, seconds: number) {
  if (seconds <= 0) return;
  const all = rows();
  const day = today();
  const r = all.find((x) => x.day === day && x.activity === activity && x.scope === scope);
  if (r) r.seconds += seconds;
  else all.push({ day, activity, scope, seconds });
  writeJSON(KEY, all);
  window.dispatchEvent(new Event('guest-time'));
}

/** The same summary the server makes for an account (backend/app/stats.py time_summary). */
export function guestTimeSummary(days = 30): TimeSummary {
  const all = rows();
  const since = new Date();
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() - (days - 1));
  const by_activity: Record<string, number> = {};
  const by_scope: TimeSummary['by_scope'] = {};
  const by_day: Record<string, number> = {};
  let total = 0, todaySec = 0;
  for (const { day, activity, scope, seconds } of all) {
    total += seconds;
    by_activity[activity] = (by_activity[activity] ?? 0) + seconds;
    if (scope) {
      const s = (by_scope[scope] ??= { total: 0, activities: {} });
      s.total += seconds;
      s.activities[activity] = (s.activities[activity] ?? 0) + seconds;
    }
    by_day[day] = (by_day[day] ?? 0) + seconds;
    if (day === today()) todaySec += seconds;
  }
  const list = Array.from({ length: days }, (_, i) => {
    const d = new Date(since);
    d.setDate(since.getDate() + i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { day: key, seconds: by_day[key] ?? 0 };
  });
  return { total, today: todaySec, by_activity, by_scope, by_day: list };
}

/** A guest's overview for the statistics page: time from this browser, card progress from this browser. */
export function guestOverview(days: number, items: Record<string, { status: string }>): Overview {
  const progress: Overview['progress'] = {};
  for (const [id, c] of Object.entries(items)) {
    const lv = id.split('-')[0];
    const p = (progress[lv] ??= { known: 0, learning: 0 });
    if (c.status === 'known' || c.status === 'learning') p[c.status] += 1;
  }
  return { time: guestTimeSummary(days), progress, quiz: { quizzes: 0, questions: 0, correct: 0 } };
}

/** After signing in: the guest's time goes to the account (once; kept here if the server is not reachable). */
export async function moveGuestTime(token: string) {
  const all = rows();
  if (!all.length) return;
  try {
    await api('/time/import', { body: { rows: all }, token });
    writeJSON(KEY, []);
  } catch { /* try again at the next sign-in */ }
}
