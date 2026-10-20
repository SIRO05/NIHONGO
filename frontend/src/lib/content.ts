import { useEffect, useState } from 'react';
import type { Level, LevelId, TransLang, Word } from './types';

const BASE = import.meta.env.BASE_URL + 'content/';

let levelsPromise: Promise<Level[]> | null = null;
/** 'free' = JMdict + Tatoeba (tools/build_vocab.py), 'tango' = the private build from the paid books */
export let contentSource: 'free' | 'tango' = 'tango';
const wordsPromises: Partial<Record<LevelId, Promise<Word[]>>> = {};

export function loadLevels(): Promise<Level[]> {
  levelsPromise ??= fetch(BASE + 'levels.json').then((r) => {
    if (!r.ok) throw new Error('content missing');
    return r.json().then((d) => {
      contentSource = d.source === 'free' ? 'free' : 'tango';
      return d.levels as Level[];
    });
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
  return path.startsWith('/') || path.includes('://') ? path : BASE + path; // imported books: an API address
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
  useAsync(() => loadLevels().then((lv) => Promise.all(lv.map((l) => loadWords(l.id)))).then((a) => a.flat()), []);

/** Word ids of a level are `${prefix}0001`…; the prefix keeps progress of different word lists apart. */
export const idPrefix = (lv: Pick<Level, 'id' | 'idPrefix'>) => lv.idPrefix ?? `${lv.id}-`;

/** The device voice always gets kana: the word's reading, and the example's reading made by tools/build_vocab.py. */
export const wordSound = (w: Word) => ({ path: w.audio.word, text: w.reading, exact: true });
export const exampleSound = (w: Word) => ({ path: w.audio.example, text: w.ex.kana || w.ex.ja, exact: w.audio.example ? !w.audio.exampleApprox : !!w.ex.kana });

/** If the text in `lang` is a stand-in from another language, return that language ("ru"), else null. */
export function fallbackLang(w: Word, field: 'tr' | 'ex', lang: TransLang): string | null {
  const f = w.fb?.find((x) => x.startsWith(`${field}.${lang}:`));
  return f ? f.split(':')[1] : null;
}

export function findSection(levels: Level[], key: string) {
  for (const lv of levels)
    for (const ch of lv.chapters)
      for (const s of ch.sections) if (s.key === key) return { level: lv, chapter: ch, section: s };
  return null;
}

/** Return [before, match, after] so the studied word can be highlighted inside its example sentence. */
export function splitHighlight(sentence: string, word: string, exact?: string): [string, string, string] {
  const at = exact ? sentence.indexOf(exact) : -1;
  if (exact && at >= 0) return [sentence.slice(0, at), exact, sentence.slice(at + exact.length)];
  const clean = word.replace(/（.*?）|\(.*?\)|〜|～/g, '');
  for (let len = clean.length; len >= 1; len--) {
    const part = clean.slice(0, len);
    const i = sentence.indexOf(part);
    if (i >= 0 && (len >= 2 || clean.length === 1)) return [sentence.slice(0, i), part, sentence.slice(i + len)];
  }
  return [sentence, '', ''];
}
