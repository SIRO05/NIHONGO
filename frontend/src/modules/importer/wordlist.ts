import type { Book, BookGroup, BookWord, Skill, Track, Unit } from '@/lib/books';
import type { Report, Source } from './analyze';

/**
 * Word list of a word book (Tango…), attached to the import as a .tsv file (tab-separated, first line = column names).
 * Only `word` and `reading` are required; the rest is used when present:
 *
 *   group        chapter title                    lesson       lesson label ("1-1", "第1回")
 *   title        lesson title                     lesson_page  PDF page where the lesson starts
 *   no           word number in the book          page         PDF page of the word
 *   word reading ru uz en                         example example_ru example_uz example_en
 *   audio        audio file name (as imported)    word_time example_time   seconds in that file: "12.30-13.05"
 *
 * With a `lesson` column the book's lessons are made from the list (one lesson per value, in order, pages from the
 * page columns) — needed for scanned books, where there is no text to find lessons in.
 */
export type WordRow = Record<string, string>;

const COLUMNS = ['group', 'lesson', 'title', 'lesson_page', 'no', 'page', 'word', 'reading', 'ru', 'uz', 'en',
  'example', 'example_ru', 'example_uz', 'example_en', 'audio', 'word_time', 'example_time'];

export function parseWordList(text: string): { rows: WordRow[]; error?: string } {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
  const head = (lines.shift() ?? '').split('\t').map((h) => h.trim().toLowerCase());
  if (!head.includes('word') || !head.includes('reading')) return { rows: [], error: `columns: ${head.join(', ')}` };
  const unknown = head.filter((h) => h && !COLUMNS.includes(h));
  const rows = lines.map((l) => Object.fromEntries(l.split('\t').map((v, i) => [head[i], v.trim()])))
    .filter((r) => r.word && r.reading);
  return { rows, error: unknown.length ? `unknown columns: ${unknown.join(', ')}` : undefined };
}

const num = (s: string | undefined) => (s && /^\d+$/.test(s) ? Number(s) : undefined);
const span = (s: string | undefined): [number, number] | undefined => {
  const m = /^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)$/.exec(s ?? '');
  return m && Number(m[2]) > Number(m[1]) ? [Number(m[1]), Number(m[2])] : undefined;
};
const base = (name: string) => name.split(/[\\/]/).pop()!.toLowerCase();
const text = (o: Record<string, string | undefined>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v));

/** Put the words into the book: into new lessons made from the list (`lesson` column) or into the analyzer's lessons by page. */
export function applyWordList(res: { book: Book; report: Report }, rows: WordRow[], src: Source): { book: Book; report: Report } {
  const n = src.pageCount;
  const tracks = new Map<string, Track>();
  for (const t of res.book.groups.flatMap((g) => g.units).flatMap((u) => u.tracks ?? [])) tracks.set(base(t.tag || t.file), t);
  const used = new Set<string>();
  const toWord = (r: WordRow, i: number): BookWord => {
    const tr = r.audio ? tracks.get(base(r.audio)) : undefined;
    if (tr) used.add(tr.id);
    const w: BookWord = { n: num(r.no) ?? i + 1, w: r.word, r: r.reading, tr: text({ ru: r.ru, uz: r.uz, en: r.en }) };
    if (r.example) w.ex = text({ ja: r.example, ru: r.example_ru, uz: r.example_uz, en: r.example_en });
    if (tr) { w.track = tr.id; w.wt = span(r.word_time); w.et = span(r.example_time); }
    const p = num(r.page);
    if (p && p <= n) w.page = p;
    return w;
  };
  const words = rows.map(toWord);

  if (!rows.some((r) => r.lesson)) {
    // no lessons in the list: each word goes to the analyzer's lesson that contains its page (or the first lesson)
    const units = res.book.groups.flatMap((g) => g.units).filter((u) => u.id.startsWith('U'));
    for (const w of words) {
      const u = units.find((x) => w.page && w.page >= x.pages[0] && w.page <= x.pages[1]) ?? units[0];
      if (u) (u.words ??= []).push(w);
    }
    return { book: { ...res.book, category: 'vocab' }, report: { ...res.report, words: words.length } };
  }

  // lessons from the list
  const lessons: { group: string; label: string; title: string; start?: number; words: BookWord[] }[] = [];
  rows.forEach((r, i) => {
    let l = lessons[lessons.length - 1];
    if (!l || l.label !== r.lesson || l.group !== (r.group ?? '')) {
      l = { group: r.group ?? '', label: r.lesson, title: r.title ?? '', start: num(r.lesson_page), words: [] };
      lessons.push(l);
    }
    l.words.push(words[i]);
  });
  for (const l of lessons) {
    const pages = l.words.map((w) => w.page).filter((p): p is number => !!p);
    l.start = Math.min(l.start ?? Infinity, ...pages);
  }
  if (lessons.some((l) => !Number.isFinite(l.start))) {
    // no page numbers: spread the lessons evenly over the book (correct them in the editor)
    lessons.forEach((l, i) => { l.start = 1 + Math.floor((i * n) / lessons.length); });
  }
  const units: Unit[] = lessons.map((l, i) => {
    const start = Math.min(n, l.start!);
    const next = lessons[i + 1]?.start;
    const last = Math.max(start, ...l.words.map((w) => w.page ?? 0));
    const end = Math.min(n, Math.max(start, next ? next - 1 : last));
    const ids = [...new Set(l.words.map((w) => w.track).filter((x): x is string => !!x))];
    const skills: Skill[] = ids.length ? ['listening'] : ['reading'];
    const u: Unit = { id: `U${String(i + 1).padStart(2, '0')}`, label: l.label, title: l.title || l.label, pages: [start, end], skills, words: l.words };
    if (ids.length) u.tracks = ids.map((id) => [...tracks.values()].find((t) => t.id === id)!);
    return u;
  });

  const groups: BookGroup[] = [];
  const first = units[0].pages[0];
  if (first > 1) groups.push({ title: 'はじめに', units: [{ id: 'INTRO', label: '0', title: 'はじめに', pages: [1, first - 1], skills: [] }] });
  units.forEach((u, i) => {
    const g = lessons[i].group || res.book.title;
    if (groups[groups.length - 1]?.title !== g || groups.length === (first > 1 ? 1 : 0)) groups.push({ title: g, units: [] });
    groups[groups.length - 1].units.push(u);
  });
  const lastPage = units[units.length - 1].pages[1];
  if (lastPage < n) groups.push({ title: '付録', units: [{ id: 'BACK', label: '付録', title: '付録', pages: [lastPage + 1, n], skills: [] }] });
  const loose = [...tracks.values()].filter((t) => !used.has(t.id));
  if (loose.length) groups.push({ title: '🎧 Audio', units: [{ id: 'AUDIO', label: '🎧', title: 'Audio', pages: [1, 1], skills: ['listening'], tracks: loose }] });

  const skills = [...new Set(units.flatMap((u) => u.skills))];
  return {
    book: { ...res.book, category: 'vocab', skills, groups, unitWord: res.book.unitWord },
    report: { ...res.report, method: 'words', units: units.length, tracksPlaced: used.size, words: words.length },
  };
}
