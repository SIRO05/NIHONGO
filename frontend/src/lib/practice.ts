import { useStudy } from '@/store/studyState';

/** Results of practice, kept in the study state (synced with the account; a guest's stay in the browser):
 *  «p:writing» — every kanji written, by the mode it was asked in (meaning + furigana → kanji / audio → kanji);
 *  «p:quiz» — the dictionary's tests by kind (word → meaning, meaning → word, reading, audio → word). */
export type WritingMode = 'meaning' | 'audio';
export interface KanjiResult { n: number; pass: number; best: number; last: number; at: string }
export type WritingLog = Record<WritingMode, Record<string, KanjiResult>>;
export interface QuizLog { n: number; total: number; correct: number; last: number; at: string } // last: % of the last test

const now = () => new Date().toISOString();

export function recordWriting(mode: WritingMode, kanji: string, score: number) {
  const st = useStudy.getState();
  const log = ((st.items['p:writing']?.value as WritingLog | undefined) ?? { meaning: {}, audio: {} });
  const cur = log[mode]?.[kanji] ?? { n: 0, pass: 0, best: 0, last: 0, at: '' };
  const next: WritingLog = { ...log, [mode]: { ...log[mode], [kanji]: { n: cur.n + 1, pass: cur.pass + (score >= 80 ? 1 : 0), best: Math.max(cur.best, score), last: score, at: now() } } };
  st.set('p:writing', next);
}

export function recordQuiz(mode: string, total: number, correct: number) {
  if (!total) return;
  const st = useStudy.getState();
  const log = (st.items['p:quiz']?.value as Record<string, QuizLog> | undefined) ?? {};
  const cur = log[mode] ?? { n: 0, total: 0, correct: 0, last: 0, at: '' };
  st.set('p:quiz', { ...log, [mode]: { n: cur.n + 1, total: cur.total + total, correct: cur.correct + correct, last: Math.round((correct / total) * 100), at: now() } });
}
