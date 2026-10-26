import { allUnits, type Book, type BookWord } from '@/lib/books';
import { analyze, type Source } from './analyze';
import type { Line } from './cards';
import type { PageText } from './pdf';

/**
 * A scanned book is imported before its text is known, so its lessons are equal chunks of pages. Once the server has
 * read the pages (OCR), the analyzer runs again on that text: real lessons (第1課, 1日目, 問題1…), the parts of a JLPT
 * test, answer and script pages, and the audio placed again. Nothing is invented: when the text shows no better
 * structure, the book stays as it is (null).
 */
export function restructure(book: Book, pages: Line[][]): Book | null {
  const tracks = allUnits(book).flatMap((u) => u.tracks ?? []);
  const src: Source = {
    fileName: book.title, title: book.title, pageCount: book.pageCount ?? pages.length, pageRatio: book.pageRatio ?? 1.414,
    outline: [], ocr: true,
    pages: pages.map((lines, i): PageText => {
      const ls = [...lines].sort((a, b) => a.y - b.y || a.x - b.x);
      const hs = ls.map((l) => l.h).sort((a, b) => a - b);
      return { n: i + 1, lines: ls.map((l) => ({ text: l.text, size: l.h, y: l.y })), body: hs[Math.floor(hs.length / 2)] ?? 0, chars: ls.reduce((a, l) => a + l.text.length, 0) };
    }),
    audio: tracks.map((t) => ({ id: t.id, name: t.tag || t.file, duration: t.duration, segments: t.segments, file: t.file })),
  };
  const res = analyze(src);
  if (res.report.method === 'chunks') return null;
  // the book's own words (a word list) go to the new lesson of their page; cards made from the text are made again
  const words = allUnits(book).flatMap((u) => (u.words ?? []).filter((w) => !w.auto).map((w) => ({ w, page: w.page ?? u.pages[0] })));
  const groups = res.book.groups.map((g) => ({
    ...g,
    units: g.units.map((u) => {
      const mine: BookWord[] = words.filter((x) => x.page >= u.pages[0] && x.page <= u.pages[1]).map((x) => x.w);
      // a track keeps its script / page notes from before
      const tr = u.tracks?.map((t) => ({ ...tracks.find((o) => o.id === t.id), ...t, script: tracks.find((o) => o.id === t.id)?.script ?? t.script }));
      return { ...u, ...(tr ? { tracks: tr } : {}), ...(mine.length ? { words: mine } : {}) };
    }),
  }));
  return {
    ...book, groups,
    answerPages: res.book.answerPages ?? book.answerPages,
    skills: res.book.skills.length ? res.book.skills : book.skills,
    unitWord: res.book.unitWord || book.unitWord,
    guide: book.guide?.summary ? book.guide : res.book.guide ?? book.guide,
  };
}
