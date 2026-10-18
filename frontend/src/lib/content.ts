import { useEffect, useState } from 'react';
import type { Level, LevelId, Word } from './types';

const BASE = import.meta.env.BASE_URL + 'content/';

let levelsPromise: Promise<Level[]> | null = null;
const wordsPromises: Partial<Record<LevelId, Promise<Word[]>>> = {};

export function loadLevels(): Promise<Level[]> {
  levelsPromise ??= fetch(BASE + 'levels.json').then((r) => {
    if (!r.ok) throw new Error('content missing');
    return r.json().then((d) => d.levels as Level[]);
  });
  return levelsPromise;
}

export function loadWords(level: LevelId): Promise<Word[]> {
  wordsPromises[level] ??= fetch(BASE + `${level}.json`).then((r) => {
    if (!r.ok) throw new Error('content missing');
    return r.json();
  });
  return wordsPromises[level]!;
}

export function audioUrl(path: string): string {
  return BASE + path;
}

type Async<T> = { data: T | null; error: boolean };

function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): Async<T> {
  const [state, setState] = useState<Async<T>>({ data: null, error: false });
  useEffect(() => {
    let alive = true;
    setState({ data: null, error: false });
    fn().then((data) => alive && setState({ data, error: false }), () => alive && setState({ data: null, error: true }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

export const useLevels = () => useAsync(loadLevels, []);
export const useWords = (level: LevelId | undefined) =>
  useAsync(() => (level ? loadWords(level) : Promise.resolve([] as Word[])), [level]);
export const useAllWords = () =>
  useAsync(() => Promise.all([loadWords('N3'), loadWords('N2')]).then((a) => a.flat()), []);

export function findSection(levels: Level[], key: string) {
  for (const lv of levels)
    for (const ch of lv.chapters)
      for (const s of ch.sections) if (s.key === key) return { level: lv, chapter: ch, section: s };
  return null;
}

/** Return [before, match, after] so the studied word can be highlighted inside its example sentence. */
export function splitHighlight(sentence: string, word: string): [string, string, string] {
  const clean = word.replace(/（.*?）|\(.*?\)|〜|～/g, '');
  for (let len = clean.length; len >= 1; len--) {
    const part = clean.slice(0, len);
    const i = sentence.indexOf(part);
    if (i >= 0 && (len >= 2 || clean.length === 1)) return [sentence.slice(0, i), part, sentence.slice(i + len)];
  }
  return [sentence, '', ''];
}
