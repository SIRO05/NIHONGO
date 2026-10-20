import type { Book, BookWord, Unit } from '@/lib/books';
import type { Word } from '@/lib/types';

/**
 * The card maker ("built-in model" for word and kanji books, works offline): reads the text of each lesson's pages
 * (the PDF's text, or the server's OCR of a scan) and makes cards only from what it can check:
 *  - words: dictionary words of the site found on the lesson's pages → reading, RU/UZ/EN translation, example and
 *    audio all come from the checked dictionary (never guessed), so a card cannot carry a wrong translation;
 *  - kanji: headword kanji (a single kanji printed much bigger than the text around it) → readings and meaning from
 *    KANJIDIC2, plus the dictionary words with that kanji printed on the same page as examples.
 * A spelling with several readings (汚れ よごれ/けがれ, 上る のぼる/あがる) or a single kanji (大 in 大さじ) is taken only
 * when the furigana printed next to it in the book confirms the reading — otherwise it is left out, never guessed.
 * Card numbers are the JMdict entry (words) and the character code (kanji), so the "known" marks stay on their card
 * when the cards are made again.
 */
export type Line = { text: string; x: number; y: number; w: number; h: number };
export interface KanjiInfo { on: string[]; kun: string[]; en: string[]; strokes: number; grade: number; jlpt: number }
export type Kind = 'vocab' | 'kanji';

const LEVEL_NUM: Record<string, number> = { N5: 5, N4: 4, N3: 3, N2: 2, N1: 1 };
const KANA_ONLY = /^[ぁ-ゟァ-ヿー]+$/;
const KANJI = /[一-鿿々]/;
const IS_KANJI = /^[一-鿿々]$/;

/** Is this a kanji book, a word book, or neither (from the title and the file name)? */
export function cardKind(book: Pick<Book, 'title' | 'titleEn' | 'category'>): Kind | null {
  const t = `${book.title} ${book.titleEn ?? ''}`;
  if (/漢字|かんじ|kanji/i.test(t)) return 'kanji';
  if (book.category === 'vocab' || /語彙|ごい|単語|たんご|goi|tango|vocabulary/i.test(t)) return 'vocab';
  return null;
}

/** Translations that are a stand-in from another language are dropped: the card then shows its own mark. */
function fromDictionary(d: Word, page: number): BookWord {
  const fb = new Set(d.fb ?? []);
  const keep = (field: 'tr' | 'ex', lang: string) => !fb.has(`${field}.${lang}:ru`) && !fb.has(`${field}.${lang}:en`);
  const tr = Object.fromEntries((['ru', 'uz', 'en'] as const).filter((l) => d.tr[l] && keep('tr', l)).map((l) => [l, d.tr[l]]));
  const w: BookWord = { n: d.src?.jmdict ?? d.num, w: d.word, r: d.reading, tr, page, auto: true, dict: d.id };
  if (d.ex.ja) w.ex = { ja: d.ex.ja, ...Object.fromEntries((['ru', 'uz', 'en'] as const).filter((l) => d.ex[l] && keep('ex', l)).map((l) => [l, d.ex[l]])) };
  w.audio = { word: d.audio.word, example: d.audio.example, approx: d.audio.exampleApprox, kana: d.ex.kana };
  return w;
}

/** Lines that are Japanese (not the English / Chinese translations printed next to the words). */
function japanese(line: string, isWord: (s: string) => boolean): boolean {
  if (/[ぁ-ゟァ-ヿ]/.test(line)) return true;
  const bare = line.replace(/[（(].*?[)）]|[\s・、。]/g, '');
  return isWord(bare); // a word printed alone in kanji (洗剤); a Chinese phrase is rarely exactly a Japanese word
}

/** Practice pages (choose a / b, fill in…) show wrong answers too: no word cards from them. */
const exercise = (lines: Line[]) => lines.some((l) => /なさい|答え[はを：:]|正しい(ほう|もの)|[（(]\s*a[.．]/.test(l.text));
/** Front and back matter: preface, contents, index (さくいん: "word……112" lines), answers — not lesson words. */
const MATTER = /^(はじめに|まえがき|本書の(使い方|特長)|この本の(使い方|特長)|目次|もくじ|索引|さくいん|解答|正解)/;
const MATTER_LINE = /^(答え|Answers?( and Explanations)?|Contents|Index)\s*$/i; // only as a heading of its own
const matter = (lines: Line[]) => lines.some((l) => MATTER.test(l.text.trim()) || MATTER_LINE.test(l.text.trim()))
  || lines.filter((l) => /^[^\d\s]{1,14}\s*[…・.\s]*\d{1,3}$/.test(l.text.trim())).length >= 12;
const LESSON_1 = /^(第\s*[1１一]\s*(週|課|回|章|部)|[1１]\s*日目|(Unit|Lesson|Chapter|Week)\s*0?1\b)/i;
const LESSON_ANY = /^(第\s*[0-9０-９一二三四五六七八九十]{1,3}\s*(週|課|回|章|部)|[0-9０-９]{1,2}\s*日目|(Unit|Lesson|Chapter|Week)\s*\d)/i;
/** Lesson pages: from the first lesson (第1週 / 1日目 / 第1課 / Unit 1 — on a page that is not the contents, which lists
 *  many lessons) to the back matter (index, answers) in the last part of the book. */
function lessonPages(pages: Line[][]): [number, number] {
  const contents = (p: Line[]) => p.filter((l) => LESSON_ANY.test(l.text.trim())).length >= 4;
  const heading = (l: Line) => l.text.trim().length <= 14 && LESSON_1.test(l.text.trim()); // a heading, not a sentence about it
  const first = pages.findIndex((p) => p.some(heading) && !contents(p)) + 1;
  const back = pages.findIndex((p, i) => i > pages.length * 0.6 && matter(p)) + 1;
  return [first || 1, back ? back - 1 : pages.length];
}

/** Hiragana, without dakuten (OCR often loses them: せんさい for せんざい). */
const plain = (s: string) => s.normalize('NFD').replace(/[\u3099\u309a]/g, '')
  .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).normalize('NFC');

/** Furigana printed around a word: small kana lines just above or below the word's place in its line. */
function furiganaNear(line: Line, from: number, len: number, all: Line[]): string[] {
  if (!line.h) return [];
  const per = line.w / Math.max(1, line.text.length);
  const a = line.x + per * from - line.h, b = line.x + per * (from + len) + line.h;
  return all.filter((f) => f !== line && f.h < line.h * 0.85 && /^[ぁ-ゟ\s]+$/.test(f.text)
      && f.y + f.h >= line.y - line.h * 1.3 && f.y <= line.y + line.h * 2.3 && f.x <= b && f.x + f.w >= a)
    .flatMap((f) => f.text.split(/\s+/)).map(plain).filter((f) => f.length >= 2);
}

export function makeCards(book: Book, pages: Line[][], words: Word[], kanji: Record<string, KanjiInfo>, kind: Kind) {
  const dict = new Map<string, Word[]>(); // spelling → its words (the easier level first)
  for (const w of words) dict.set(w.word, [...(dict.get(w.word) ?? []), w]);
  const byFirst = new Map<string, string[]>();
  for (const k of dict.keys()) {
    if (KANA_ONLY.test(k) && k.length < 3) continue; // short kana (する, の…) are everywhere
    byFirst.set(k[0], [...(byFirst.get(k[0]) ?? []), k]);
  }
  for (const list of byFirst.values()) list.sort((a, b) => b.length - a.length);
  const level = LEVEL_NUM[book.level ?? ''] ?? 3;
  // words much easier than the book are not what it teaches (an N3 book: no N5 words)
  const useful = (w: Word) => level >= 4 || (LEVEL_NUM[w.level] ?? 1) <= level + 1;

  /** Words of a line whose reading is certain; `all` = the page's lines (for furigana). */
  const find = (line: Line, all: Line[]): Word[] => {
    const out: Word[] = [];
    const text = line.text;
    for (let i = 0; i < text.length;) {
      const hit = (byFirst.get(text[i]) ?? []).find((k) => text.startsWith(k, i));
      if (!hit) { i++; continue; }
      const cands = dict.get(hit)!;
      const single = hit.length === 1 && KANJI.test(hit);
      if (!KANJI.test(hit) || (cands.length === 1 && !cands[0].amb && (!single || text.replace(/[（(].*?[)）]|\s/g, '') === hit))) {
        out.push(cands[0]); // kana word, or a spelling with only one reading (a single kanji only when printed alone)
      } else {
        const fur = furiganaNear(line, i, hit.length, all);
        const ok = cands.filter((w) => fur.some((f) => plain(w.reading).includes(f)));
        if (ok.length === 1) out.push(ok[0]); // the book's furigana says which reading: otherwise left out
      }
      i += hit.length;
    }
    return out;
  };
  const dictHas = (s: string) => dict.has(s);
  const withKanji = (k: string) => words.filter((w) => w.word.includes(k));

  const [start, end] = lessonPages(pages);
  const seen = new Set<number>();
  let nWords = 0, nKanji = 0;
  const unitCards = (u: Unit): BookWord[] => {
    const cards: BookWord[] = [];
    for (let p = u.pages[0]; p <= u.pages[1]; p++) {
      if (p < start || p > end || matter(pages[p - 1] ?? [])) continue;
      const lines = (pages[p - 1] ?? []).filter((l) => japanese(l.text, dictHas));
      if (kind === 'vocab') {
        if (exercise(pages[p - 1] ?? [])) continue;
        for (const l of lines) for (const w of find(l, lines)) {
          const card = fromDictionary(w, p);
          if (!useful(w) || seen.has(card.n)) continue;
          seen.add(card.n); cards.push(card); nWords++;
        }
      } else {
        const hs = lines.map((l) => l.h).filter((h) => h > 0).sort((a, b) => a - b);
        const median = hs[Math.floor(hs.length / 2)] ?? 0;
        for (const l of lines) {
          const k = l.text.trim();
          if (!median || !IS_KANJI.test(k) || l.h < median * 1.6 || !kanji[k] || seen.has(k.codePointAt(0)!)) continue;
          // example words: dictionary words with this kanji on the same page, the nearest lines first
          const near = [...lines].sort((a, b) => Math.abs(a.y - l.y) - Math.abs(b.y - l.y));
          const ex: Word[] = [];
          for (const x of near) for (const w of find(x, lines)) if (w.word.length > 1 && w.word.includes(k) && !ex.includes(w) && ex.length < 3) ex.push(w);
          if (!ex.length) { // nothing printed nearby: the easiest dictionary words with this kanji (the kanji alone first)
            const lv = (w: Word) => -(LEVEL_NUM[w.level] ?? 0);
            ex.push(...withKanji(k).filter((w) => w.word.length > 1 || w.word === k) // from the dictionary itself: its reading is right
              .sort((a, b) => Number(b.word === k) - Number(a.word === k) || lv(a) - lv(b)).slice(0, 2));
          }
          seen.add(k.codePointAt(0)!);
          cards.push(kanjiCard(k, kanji[k], ex, p, withKanji(k))); nKanji++;
        }
      }
    }
    return cards;
  };

  const groups = book.groups.map((g) => ({
    ...g,
    units: g.units.map((u) => {
      const own = (u.words ?? []).filter((w) => !w.auto); // a word list given at import stays as it is
      if (own.length || !/^U\d+$/.test(u.id)) return u;
      const cards = unitCards(u);
      return cards.length ? { ...u, words: cards } : { ...u, words: undefined };
    }),
  }));
  return { book: { ...book, groups }, words: nWords, kanji: nKanji };
}

const okuri = (s: string) => s.replace(/\./g, '').replace(/^-|-$/g, ''); // と.める → とめる

/** Readings of the kanji that are really used: those found in the readings of dictionary words written with it. */
function usedReadings(k: string, info: KanjiInfo, vocab: Word[]): string[] {
  const reads = vocab.map((w) => plain(w.reading));
  const on = info.on.filter((r) => reads.some((x) => x.includes(plain(r))));
  const kun = info.kun.filter((r) => {
    const stem = plain(r.split('.')[0].replace(/^-|-$/g, ''));
    return vocab.some((w) => w.word.startsWith(k) && plain(w.reading).startsWith(stem));
  }).map(okuri);
  const out = [...on.slice(0, 3), ...kun.slice(0, 3)];
  return out.length ? [...new Set(out)] : info.on.slice(0, 1).concat(info.kun.slice(0, 1).map(okuri));
}

function kanjiCard(k: string, info: KanjiInfo, ex: Word[], page: number, vocab: Word[]): BookWord {
  const list = (lang: 'ru' | 'uz' | 'en') => ex
    .filter((w) => w.tr[lang] && !(w.fb ?? []).some((f) => f.startsWith(`tr.${lang}:`)))
    .map((w) => `${w.word}（${w.reading}）— ${w.tr[lang].split(';')[0]}`).join('; ');
  const en = [info.en.join(', '), list('en')].filter(Boolean).join(' · ');
  return {
    n: k.codePointAt(0)!, w: k, r: usedReadings(k, info, vocab).join('、'), auto: true, page, kanji: { strokes: info.strokes },
    tr: Object.fromEntries(Object.entries({ ru: list('ru'), uz: list('uz'), en }).filter(([, v]) => v)),
  };
}

/** Text of every page from the server's OCR file: [[x, y, w, h, text], …] per page. */
export const ocrLines = (pages: [number, number, number, number, string][][]): Line[][] =>
  pages.map((p) => p.map(([x, y, w, h, text]) => ({ text, x, y, w, h })));

/** Text of every page from text.json (PDFs with a text layer): no positions, so no kanji headwords. */
export const textLines = (pages: string[]): Line[][] =>
  pages.map((t) => t.split('\n').filter(Boolean).map((text) => ({ text, x: 0, y: 0, w: 0, h: 0 })));

export const hasText = (pages: Line[][]) => pages.filter((p) => p.some((l) => KANJI.test(l.text) || KANA_ONLY.test(l.text))).length > pages.length * 0.3;
