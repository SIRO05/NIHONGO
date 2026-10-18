import { useEffect, useState } from 'react';
import { api } from './api';

/** Textbook library (grammar / reading / listening). Built by tools/books/build_books.py. */
export type Skill = 'grammar' | 'reading' | 'listening';
export const SKILLS: Skill[] = ['grammar', 'reading', 'listening'];
export const LEVELS = ['N5', 'N4', 'N3', 'N2', 'N1'] as const;
/** Every book belongs to exactly one library section. */
export type Category = Skill | 'exam';
export const CATEGORIES: Category[] = ['grammar', 'reading', 'listening', 'exam'];
/** Where a book lives in the site: its section page and the nav label key. */
export const sectionOf = (b: { category?: Category }) =>
  !b.category || b.category === 'exam' ? { to: '/library', label: 'nav.library' } : { to: `/study/${b.category}`, label: `nav.${b.category}` };

export interface Track {
  id: string; // "01-02"
  file: string;
  kind: string; // listening | dialogue | grammar | speaking | reading | classroom | ...
  tag: string;
  lesson: number;
  duration: number;
  segments: [number, number][]; // phrases (speech between pauses)
  page?: number | null; // book page where the task with this track is
  script?: string; // transcript
  scriptPage?: number; // book page with the (scanned) transcript, when there is no text
}

export interface Unit {
  id: string;
  label: string; // "第1課", "1週1日", ...
  title: string;
  pages: [number, number];
  skills: Skill[];
  tracks?: Track[];
  answerPages?: [number, number];
  points?: string[]; // grammar patterns taught in this lesson (from the book's contents)
  answerKey?: { q: string; a: string }[]; // official answer key → automatic checking
}

export interface BookGroup { title: string; units: Unit[] }

export interface BookSummary {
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

export interface Book extends Omit<BookSummary, 'units' | 'tracks' | 'cover'> {
  pageCount?: number;
  pageRatio?: number;
  answerPages?: [number, number];
  groups: BookGroup[];
}

const BASE = import.meta.env.BASE_URL + 'content/books/';
export const bookAsset = (bookId: string, path: string) => `${BASE}${bookId}/${path}`;
export const pageUrl = (bookId: string, page: number) => bookAsset(bookId, `p/${String(page).padStart(4, '0')}.webp`);

let indexPromise: Promise<BookSummary[]> | null = null;
const bookPromises: Record<string, Promise<Book>> = {};

export function loadLibrary(): Promise<BookSummary[]> {
  indexPromise ??= fetch(BASE + 'index.json').then((r) => {
    if (!r.ok) throw new Error('library missing');
    return r.json().then((d) => d.books as BookSummary[]);
  });
  return indexPromise;
}

export function loadBook(id: string): Promise<Book> {
  bookPromises[id] ??= fetch(BASE + `${id}/book.json`).then((r) => {
    if (!r.ok) throw new Error('book missing');
    return r.json();
  });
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
export const useBook = (id: string | undefined) => useAsync(() => (id ? loadBook(id) : Promise.reject()), [id]);

export const allUnits = (book: Book) => book.groups.flatMap((g) => g.units);
export const findUnit = (book: Book, unitId: string) => allUnits(book).find((u) => u.id === unitId);
export const unitPages = (u: Unit) => Array.from({ length: u.pages[1] - u.pages[0] + 1 }, (_, i) => u.pages[0] + i);
