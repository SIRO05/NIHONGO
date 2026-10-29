import { clipUrl } from './audioFixes';
import { allUnits, bookAsset, isImported, type Book, type BookWord, type Track, type Unit } from './books';
import type { LevelId, TransLang, Word } from './types';

const LANGS: TransLang[] = ['ru', 'uz', 'en'];

/** Hiragana without dakuten — readings compare the same however they were typed or recognised. */
export const plainKana = (s: string) => s.normalize('NFD').replace(/[\u3099\u309a]/g, '')
  .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).normalize('NFC');

/** The dictionary's words by spelling + reading: a book word that is the same word shares its id (and its marks). */
export type DictIndex = Map<string, string>;
export function dictIndex(words: Word[]): DictIndex {
  const m: DictIndex = new Map();
  for (const w of words) {
    const k = `${w.word}|${plainKana(w.reading)}`;
    if (!m.has(k)) m.set(k, w.id);
  }
  return m;
}

/** Progress id of a book word: the dictionary word's id when it is the same word (one mark in the dictionary and in
 *  the book), otherwise "<book id>-<number>" (a word only this book has). */
export const bookWordId = (bookId: string, w: BookWord, index?: DictIndex) =>
  (w.kanji ? undefined : w.dict ?? index?.get(`${w.w}|${plainKana(w.r)}`)) ?? `${bookId}-${w.n}`; // a kanji card is not the word
const KANJI = /[一-鿿々]/;

/** Text in the wanted language, or the first other language that has it (marked on the card, like the dictionary). */
function pick(texts: Partial<Record<string, string>> | undefined, lang: TransLang, field: string, fb: string[]) {
  if (texts?.[lang]) return texts[lang]!;
  const other = (['ru', 'en', 'uz'] as TransLang[]).find((l) => l !== lang && texts?.[l]);
  if (!other) return '';
  fb.push(`${field}.${lang}:${other}`);
  return texts![other]!;
}

/** A clip of the lesson's track. An imported book's is cut on the server exactly (a browser asked to play a piece of
 *  a long mp3 seeks only roughly: the word started late or with the one before); a book built into the site plays only
 *  [start, end] of the file (media fragment), so words never run together. */
function clip(book: Book, tracks: Track[], w: BookWord, t?: [number, number]) {
  const tr = tracks.find((x) => x.id === w.track); // any lesson's: the editor may have moved the track
  if (!tr || !t) return '';
  return isImported(book.id) ? clipUrl(book.id, { src: tr.file, s: t[0], e: t[1] }) : `${bookAsset(book.id, tr.file)}#t=${t[0].toFixed(2)},${t[1].toFixed(2)}`;
}
const piece = (tracks: Track[], w: BookWord, t?: [number, number]) => {
  const tr = tracks.find((x) => x.id === w.track);
  return tr && t ? { src: tr.file, s: t[0], e: t[1] } : undefined;
};

/** The words of a lesson as dictionary words, so the dictionary's cards, list and test work for them unchanged.
 *  Progress ids are "<book id>-<word number>": they belong to this copy of the book only. */
export function bookWords(book: Book, unit: Unit, index?: DictIndex): Word[] {
  const level = (/^N[1-5]$/.test(book.level ?? '') ? book.level : 'N3') as LevelId;
  const tracks = allUnits(book).flatMap((u) => u.tracks ?? []);
  const seen = new Set<string>(); // one card per word even if the book lists it twice
  return (unit.words ?? []).filter((w) => { const id = bookWordId(book.id, w, index); return !seen.has(id) && !!seen.add(id); }).map((w, i) => {
    const fb: string[] = [];
    const tr = Object.fromEntries(LANGS.map((l) => [l, pick(w.tr, l, 'tr', fb)])) as Record<TransLang, string>;
    const ex = w.ex?.ja
      ? { ja: w.ex.ja, ...Object.fromEntries(LANGS.map((l) => [l, pick(w.ex, l, 'ex', fb)])) } as Word['ex']
      : { ja: '', en: '', ru: '', uz: '' };
    if (w.audio?.kana) ex.kana = w.audio.kana; // the example's checked reading: the device voice reads it exactly
    return {
      // num = place in the lesson (shown as №); the id keeps the stable number (book's own or the dictionary entry)
      id: bookWordId(book.id, w, index), level, num: w.auto ? i + 1 : w.n, chapter: 0, section: 0, sectionKey: `${book.id}:${unit.id}`,
      word: w.w, reading: w.r, hasKanji: KANJI.test(w.w), tr, ex,
      // the book's CD (word lists) or the dictionary's files (cards made by the card maker)
      audio: w.audio
        ? { word: w.audio.word, example: w.audio.example, exampleApprox: w.audio.approx }
        : { word: clip(book, tracks, w, w.wt), example: clip(book, tracks, w, w.et) },
      hl: ex.ja.includes(w.w) ? w.w : undefined, fb: fb.length ? fb : undefined,
      fix: { key: `book:${book.title}:${w.n}`, book: isImported(book.id) ? book.id : undefined, lib: isImported(book.id) ? undefined : book.id, own: book.mine,
        ...(w.audio ? {} : { word: piece(tracks, w, w.wt), example: piece(tracks, w, w.et) }) },
    };
  });
}
