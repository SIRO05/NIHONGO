import { useEffect, useState } from 'react';
import { api, API_BASE, getToken } from './api';
import { BUILTIN_BOOKS } from './builtinBooks';

/** Textbook library (grammar / reading / listening). Built by tools/books/build_books.py. */
export type Skill = 'grammar' | 'reading' | 'listening';
export const SKILLS: Skill[] = ['grammar', 'reading', 'listening'];
export const LEVELS = ['N5', 'N4', 'N3', 'N2', 'N1'] as const;
/** Every book belongs to exactly one library section. */
export type Category = Skill | 'exam' | 'vocab';
export const CATEGORIES: Category[] = ['grammar', 'reading', 'listening', 'vocab', 'exam'];
/** Grammar, reading and listening books have their own study section; mock tests and word books live in the library. */
export const isSkill = (c: Category | undefined): c is Skill => !!c && c !== 'exam' && c !== 'vocab';
/** Where a book lives in the site: its section page and the nav label key. */
export const sectionOf = (b: { category?: Category }) =>
  b.category === 'exam' ? { to: '/tests', label: 'nav.tests' }
    : !isSkill(b.category) ? { to: '/library', label: 'nav.library' } : { to: `/study/${b.category}`, label: `nav.${b.category}` };

export interface Track {
  id: string; // "01-02"
  file: string;
  kind: string; // listening (聴解 task) | reading (text read aloud) | dialogue | exercise | words | grammar | speaking | classroom | ...
  label?: string; // what the user sees: «聴解 問題3・2番», «本文（テキスト）» (tools/classify_tracks.py, the importer)
  synthetic?: boolean; // made by speech synthesis (tools/tts_book.py), not recorded
  tag: string;
  lesson: number;
  duration: number;
  segments: [number, number][]; // phrases (speech between pauses)
  page?: number | null; // book page where the task with this track is
  script?: string; // transcript
  scriptPage?: number; // book page with the (scanned) transcript, when there is no text
}

/** Kinds of tracks in the order the player groups them, with their icons. */
export const TRACK_KINDS = ['reading', 'dialogue', 'listening', 'exercise', 'grammar', 'words', 'speaking', 'classroom', 'kanji', 'sounds', 'shadowing', 'tts'];
export const KIND_ICON: Record<string, string> = {
  reading: '📖', dialogue: '💬', listening: '🎧', exercise: '✍', grammar: '📐', words: '🗣', speaking: '🎤', classroom: '🏫', tts: '🤖',
};
/** «🎧 聴解 問題3・2番» — the kind's icon, the label found for the track (or the kind's name) and 🤖 for synthesis. */
export function trackTitle(tr: Track, kindName: (kind: string) => string): string {
  return `${KIND_ICON[tr.kind] ?? '🔊'} ${tr.label || kindName(tr.kind)}${tr.synthetic && !(tr.label ?? '').includes('🤖') ? ' · 🤖' : ''}`;
}

/** A test of the lesson, numbered as in the book (tools/build_tests.py, or set by the owner): one block per 問題. */
// label: «1(1)»; doubt: a draft's answer the recognition is not sure of (tools/textbook_tests.py) — the owner checks it
export interface TestItem { n: number; label?: string; opts: number; a: number | null; track?: string; text?: string; choices?: string[]; doubt?: boolean }
export interface TestBlock { title: string; items: TestItem[]; page?: number; track?: string }

export interface Unit {
  id: string;
  label: string; // "第1課", "1週1日", ...
  title: string;
  pages: [number, number];
  skills: Skill[];
  tracks?: Track[];
  test?: TestBlock[];
  // a test made offline from the answer pages, waiting for the owner's «Проверить тест» (tools/textbook_tests.py)
  testDraft?: { blocks: TestBlock[]; keyPages: number[]; made?: string };
  answerPages?: [number, number];
  points?: string[]; // grammar patterns taught in this lesson (from the book's contents)
  answerKey?: { q: string; a: string }[]; // official answer key → automatic checking
  words?: BookWord[]; // word books (Tango…): from the word list attached at import (modules/importer/wordlist.ts)
}

/** One word of a word book. Times are seconds inside the lesson's audio track: the word alone, the example alone. */
export interface BookWord {
  n: number; // number in the book
  w: string;
  r: string; // reading in kana
  tr: Partial<Record<'en' | 'ru' | 'uz', string>>;
  ex?: Partial<Record<'ja' | 'en' | 'ru' | 'uz', string>>;
  track?: string; // id of the lesson's audio track
  wt?: [number, number];
  et?: [number, number];
  page?: number;
  auto?: boolean; // made by the card maker (modules/importer/cards.ts), made again on request; a word list's stay
  dict?: string; // the dictionary word it was made from
  audio?: { word: string; example: string; approx?: boolean; kana?: string }; // the dictionary's audio files
  kanji?: { strokes: number }; // a kanji card
}

export interface BookGroup { title: string; units: Unit[] }

/** The authors' own recommendations, found by the importer in the preface (はじめに / 本書の使い方). */
export interface BookGuide {
  pages?: [number, number]; // pages of the preface / "how to use this book"
  tips?: string[]; // sentences from those pages (offline analyzer)
  summary?: string; // AI: how the authors intend the book to be used
  steps?: string[]; // AI: a routine for one lesson
  schedule?: string;
}

/** Imported books (see lib/imports.ts) carry who owns them and who can see them. */
export interface ImportInfo {
  source?: 'import';
  status?: 'draft' | 'ready';
  share?: 'private' | 'class';
  mine?: boolean;
  owner?: { id: number; name: string };
  sizeMb?: number;
}

export interface BookSummary extends ImportInfo {
  id: string;
  series: string;
  seriesTitle: string;
  title: string;
  titleEn: string;
  level: string;
  category?: Category;
  cefr?: string;
  skills: Skill[];
  publisher: string;
  free?: boolean;
  unitWord?: string;
  units: number;
  tracks: number;
  cover: string | null;
}

export interface Book extends Omit<BookSummary, 'units' | 'tracks' | 'cover' | 'sizeMb'> {
  pageCount?: number;
  guide?: BookGuide;
  pageRatio?: number;
  answerPages?: [number, number];
  groups: BookGroup[];
}

const BASE = import.meta.env.BASE_URL + 'content/books/';
/** Imported books have ids "my-…" and are served by the API (only to their owner / class, only in the local network).
 *  In the portable copy they are built in (lib/builtinBooks.ts): same "my-…" id, static files. */
export const isImported = (bookId: string) => bookId.startsWith('my-') && !BUILTIN_BOOKS.has(bookId);
export const bookAsset = (bookId: string, path: string) =>
  isImported(bookId) ? `${API_BASE}/imports/${bookId}/files/${path}` : `${BASE}${bookId}/${path}`;
export const pageUrl = (bookId: string, page: number) => bookAsset(bookId, `p/${String(page).padStart(4, '0')}.webp`);

let indexPromise: Promise<BookSummary[]> | null = null;
let indexToken: string | null | undefined;
let bookPromises: Record<string, Promise<Book>> = {};

/** Forget cached lists/books (after an import, an edit, or when the signed-in user changes). */
export function invalidateLibrary() {
  indexPromise = null;
  bookPromises = {};
}

/** Shared library (free books built by tools/books/build_books.py) + the books this user imported or got from a teacher. */
export function loadLibrary(): Promise<BookSummary[]> {
  if (indexToken !== getToken()) { invalidateLibrary(); indexToken = getToken(); }
  indexPromise ??= (async () => {
    const [shared, mine] = await Promise.allSettled([
      fetch(BASE + 'index.json').then((r) => {
        if (!r.ok) throw new Error('library missing');
        return r.json().then((d) => d.books as BookSummary[]);
      }),
      getToken() ? api<BookSummary[]>('/imports') : Promise.resolve([]),
    ]);
    if (shared.status === 'rejected' && mine.status === 'rejected') throw new Error('library missing');
    const imported = mine.status === 'fulfilled' ? mine.value.filter((b) => b.status === 'ready') : [];
    return [...imported, ...(shared.status === 'fulfilled' ? shared.value : [])];
  })();
  indexPromise.catch(() => { indexPromise = null; });
  return indexPromise;
}

export function loadBook(id: string): Promise<Book> {
  bookPromises[id] ??= isImported(id)
    ? api<Book>(`/imports/${id}/book.json`)
    : fetch(BASE + `${id}/book.json`).then((r) => {
      if (!r.ok) throw new Error('book missing');
      return r.json();
    });
  bookPromises[id].catch(() => { delete bookPromises[id]; });
  return bookPromises[id];
}

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data: T | null; error: boolean }>({ data: null, error: false });
  useEffect(() => {
    let alive = true;
    setState({ data: null, error: false });
    fn().then((data) => alive && setState({ data, error: false }), () => alive && setState({ data: null, error: true }));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

export const useLibrary = () => useAsync(loadLibrary, []);

/** Book ids hidden by an admin (empty when the API is unavailable, e.g. static hosting). */
export function loadHidden(): Promise<string[]> {
  return api<string[]>('/library/hidden').catch(() => []);
}
export const useHiddenBooks = () => useAsync(loadHidden, []);
/** ver: a new number loads the book again (after it was saved). */
export const useBook = (id: string | undefined, ver = 0) => useAsync(() => (id ? loadBook(id) : Promise.reject()), [id, ver]);

export const allUnits = (book: Book) => book.groups.flatMap((g) => g.units);
export const findUnit = (book: Book, unitId: string) => allUnits(book).find((u) => u.id === unitId);
export const unitPages = (u: Unit) => Array.from({ length: u.pages[1] - u.pages[0] + 1 }, (_, i) => u.pages[0] + i);
