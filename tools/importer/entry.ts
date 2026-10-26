// Node side of tools/import_book.py: the site's own analyzer, word-list builder and card maker (the same code as the
// import wizard in the browser), run on the text and audio that import_book.py prepared. Bundled with esbuild.
import { readFileSync, writeFileSync } from 'node:fs';
import { analyze, type Source } from '@/modules/importer/analyze';
import { cardKind, makeCards, type KanjiInfo, type Line } from '@/modules/importer/cards';
import { applyWordList, parseWordList } from '@/modules/importer/wordlist';
import type { Word } from '@/lib/types';

interface Input { source: Source; words?: string; lines: Line[][]; content: string; title?: string; level?: string; category?: string }
const input: Input = JSON.parse(readFileSync(process.argv[2], 'utf8'));
let res = analyze(input.source);
const log: string[] = [`analyzer: ${res.report.method}, ${res.report.units} lessons, audio ${res.report.tracksPlaced}/${res.report.tracks}`];
if (input.words) {
  const wl = parseWordList(input.words);
  if (!wl.rows.length) throw new Error(`word list: ${wl.error}`);
  res = applyWordList(res, wl.rows, input.source);
  log.push(`word list: ${res.report.units} lessons, ${res.report.words} words`);
}
const book = res.book;
if (input.title) book.title = input.title;
if (input.level) book.level = input.level;
if (input.category) book.category = input.category as typeof book.category;
const kind = cardKind(book);
const fromList = book.groups.some((g) => g.units.some((u) => u.words?.some((w) => !w.auto)));
let out = book;
if (kind && !fromList) {
  const words: Word[] = ['N5', 'N4', 'N3', 'N2', 'N1'].flatMap((l) => JSON.parse(readFileSync(`${input.content}/${l}.json`, 'utf8')));
  const kanji: Record<string, KanjiInfo> = JSON.parse(readFileSync(`${input.content}/kanji.json`, 'utf8'));
  const r = makeCards(book, input.lines, words, kanji, kind);
  out = { ...r.book, category: 'vocab' };
  log.push(`cards: ${r.words} words, ${r.kanji} kanji`);
}
writeFileSync(process.argv[3], JSON.stringify({ book: out, report: res.report, log }));
