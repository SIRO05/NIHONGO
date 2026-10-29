import { useEffect, useState } from 'react';
import type { Level, LevelId, TransLang, Word } from './types';
import { findInSentence } from './highlight';
import type { SoundFix } from './audioFixes';
import type { Sound } from '@/components/AudioButton';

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
  // imported books: an API address; books built into the portable copy: already a content address (bookAsset)
  return path.startsWith('/') || path.includes('://') || path.startsWith(BASE) ? path : BASE + path;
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
const soundFix = (w: Word, part: 'word' | 'example'): SoundFix => ({
  key: `${w.fix?.key ?? `dict:${w.id}`}:${part}`, label: part === 'word' ? w.word : w.ex.ja,
  reading: part === 'word' ? w.reading : w.ex.kana, book: w.fix?.book, lib: w.fix?.lib, own: w.fix?.own, clip: w.fix?.[part],
  credit: part === 'example' && w.credit ? w.credit : (part === 'word' ? w.audio.word : w.audio.example).includes('tts/') ? 'tts' : undefined,
});
const own = (w: Word) => w.id.startsWith('own-'); // own cards: the user's own voice, nothing to report
export const wordSound = (w: Word): Sound => ({ path: w.audio.word, text: w.reading, exact: true, fix: own(w) ? undefined : soundFix(w, 'word') });
export const exampleSound = (w: Word): Sound => ({ path: w.audio.example, text: w.ex.kana || w.ex.ja, exact: w.audio.example ? !w.audio.exampleApprox : !!w.ex.kana, fix: own(w) ? undefined : soundFix(w, 'example') });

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
/** The word inside its example: the form saved at build time (`exact`) if it is there, otherwise found by its
 *  conjugations and reading (lib/highlight.ts: 行く → 行った, 高い → 高かった, 分かる → わかります). */
export function splitHighlight(sentence: string, word: string, exact?: string, reading?: string, kana?: string): [string, string, string] {
  const at = exact ? sentence.indexOf(exact) : -1;
  if (exact && at >= 0) return [sentence.slice(0, at), exact, sentence.slice(at + exact.length)];
  return findInSentence(sentence, word, reading, kana);
}
