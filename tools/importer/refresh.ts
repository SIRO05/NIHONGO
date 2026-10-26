// Node side of tools/refresh_book.py: find the lessons of a scanned book in its recognised text (restructure) and
// make its word / kanji cards — the same code as the buttons on the book page.
import { readFileSync, writeFileSync } from 'node:fs';
import type { Book } from '@/lib/books';
import { cardKind, makeCards, type KanjiInfo, type Line } from '@/modules/importer/cards';
import { restructure } from '@/modules/importer/restructure';
import type { Word } from '@/lib/types';

interface Input { book: Book; lines: Line[][]; content: string; lessons: boolean; cards: boolean }
const input: Input = JSON.parse(readFileSync(process.argv[2], 'utf8'));
let book = input.book;
const log: string[] = [];
if (input.lessons) {
  const better = restructure(book, input.lines);
  log.push(better ? `lessons: ${better.groups.reduce((a, g) => a + g.units.length, 0)} (from the text)` : 'lessons: no headings found, kept');
  if (better) book = better;
}
const kind = cardKind(book);
if (input.cards && kind && !book.groups.some((g) => g.units.some((u) => u.words?.some((w) => !w.auto)))) {
  const words: Word[] = ['N5', 'N4', 'N3', 'N2', 'N1'].flatMap((l) => JSON.parse(readFileSync(`${input.content}/${l}.json`, 'utf8')));
  const kanji: Record<string, KanjiInfo> = JSON.parse(readFileSync(`${input.content}/kanji.json`, 'utf8'));
  const r = makeCards(book, input.lines, words, kanji, kind);
  book = { ...r.book, category: 'vocab' };
  log.push(`cards: ${r.words} words, ${r.kanji} kanji`);
}
writeFileSync(process.argv[3], JSON.stringify({ book, log }));
