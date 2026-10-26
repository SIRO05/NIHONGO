import type { AIBook } from '@/lib/imports';
import { isSkill, type Book, type BookGroup, type Category, type Skill, type Track, type Unit } from '@/lib/books';
import type { OutlineItem, PageText } from './pdf';

/**
 * Offline analyzer: turns a PDF (+ audio files) into the site's book structure — groups → lessons → pages,
 * audio tracks per lesson, answer/transcript pages, grammar points, the authors' study tips.
 * It works without internet; with a Claude key the result is refined by AI (mergeAI below).
 *
 * Order of evidence: the PDF outline (bookmarks) → lesson headings on the pages (第1課, 1日目, 第2週, Unit 3…)
 * → equal chunks of pages (always works; the teacher can correct everything in the editor).
 */
export interface Source {
  fileName: string;
  pageCount: number;
  pageRatio: number;
  pages: PageText[]; // text of every page (empty lines for scans)
  outline: OutlineItem[];
  title?: string; // PDF metadata
  audio: { id: string; name: string; duration: number; segments: [number, number][]; file: string }[];
  ocr?: boolean; // the text was recognised from a scan: its lines hold noise, titles only from the contents
}
export type Method = 'outline' | 'headings' | 'chunks' | 'ai' | 'words';
export interface Report {
  method: Method; scanned: boolean; units: number; tocPages: number[];
  tracks: number; tracksPlaced: number; answerPages?: [number, number]; guidePages?: [number, number]; aiNotes?: string; aiWarnings?: string[]; words?: number;
}

// ---------------------------------------------------------------- numbers
const KANJI: Record<string, number> = { 〇: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
export function toNum(raw: string): number {
  const s = raw.replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0));
  if (/^\d+$/.test(s)) return Number(s);
  let n = 0, cur = 0;
  for (const ch of s) {
    if (ch === '十') { n += (cur || 1) * 10; cur = 0; } else if (ch in KANJI) cur = KANJI[ch];
  }
  return n + cur;
}
const N = '([0-9０-９]{1,3}|[一二三四五六七八九十]{1,3})';

interface Pattern { key: string; re: RegExp; word: string; level: 'group' | 'unit' }
const PATTERNS: Pattern[] = [
  { key: 'week', re: new RegExp(`第\\s*${N}\\s*週`), word: '週', level: 'group' },
  { key: 'part', re: new RegExp(`第\\s*${N}\\s*部`), word: '部', level: 'group' },
  { key: 'day', re: new RegExp(`${N}\\s*日目`), word: '日', level: 'unit' },
  { key: 'ka', re: new RegExp(`(?:第\\s*${N}\\s*課|^${N}\\s*課)`), word: '課', level: 'unit' },
  { key: 'kai', re: new RegExp(`第\\s*${N}\\s*回`), word: '回', level: 'unit' },
  { key: 'sho', re: new RegExp(`第\\s*${N}\\s*章`), word: '章', level: 'unit' },
  { key: 'unit', re: /\b(?:Unit|UNIT|Lesson|LESSON|Chapter|CHAPTER)\s*(\d{1,3})\b/, word: 'Unit', level: 'unit' },
  { key: 'kata', re: new RegExp(`(?:ユニット|レッスン|トピック)\\s*${N}`), word: 'Unit', level: 'unit' },
  { key: 'mondai', re: new RegExp(`^問題\\s*${N}`), word: '問題', level: 'unit' },
];
const matchNum = (p: Pattern, text: string) => {
  const m = p.re.exec(text);
  if (!m) return null;
  const raw = m.slice(1).find((x) => x !== undefined);
  return raw ? { num: toNum(raw), label: m[0].trim(), rest: text.slice((m.index ?? 0) + m[0].length) } : null;
};

/** A heading's neighbour that is not a title: furigana, a section word (単語, 文法の練習…), a page number. */
const notTitle = (s: string) => s.length < 2 || /^[ぁ-ゟ\s]{1,6}$/.test(s) || /^[0-9０-９\s]+$/.test(s)
  || /^(単語|文法の練習|まとめの練習|例文|もんだい|問題|練習|確認|ことば|会話)$/.test(s.trim());
const cleanTitle = (s: string) => s.replace(/^[\s　:：・\-–—.．、]+/, '').replace(/[.．…・\s　]{3,}\s*\d+\s*$/, '').replace(/\s*\d+\s*$/, '').trim().slice(0, 60);
/** Lines that may be headings: the top of the page and text set larger than the body. */
const headLines = (p: PageText) => p.lines.filter((l, i) => i < 5 || l.size >= p.body * 1.25).map((l) => l.text);
const allText = (p: PageText) => p.lines.map((l) => l.text).join('\n');

// ---------------------------------------------------------------- book-level facts
const CAT_WORDS: [Category, RegExp][] = [
  ['grammar', /文法|ぶんぽう|grammar|bunpou|bunpo/i],
  ['reading', /読解|どっかい|reading|dokkai/i],
  ['listening', /聴解|ちょうかい|聞く|listening|choukai/i],
  // word and kanji books before tests: "日本語能力試験N3単語" is a word book (a tie keeps the earlier entry)
  ['vocab', /語彙|ごい|漢字|かんじ|単語|たんご|goi|kanji|tango|vocabulary/i],
  ['exam', /模試|模擬|試験|問題集|問題例|mondai|もんだい|practice test|mock|jlpt/i],
];
export function guessLevel(text: string): string {
  const m = /[NＮ]\s?([1-5１-５])/.exec(text);
  return m ? `N${toNum(m[1])}` : '';
}
export function guessCategory(name: string, text: string, hasAudio: boolean): Category {
  for (const src of [name, text]) {
    const scores = CAT_WORDS.map(([c, re]) => [c, (src.match(new RegExp(re, 'gi')) ?? []).length] as const).sort((a, b) => b[1] - a[1]);
    if (scores[0][1] > 0) return scores[0][0];
  }
  return hasAudio ? 'listening' : 'exam';
}
const skillsFor = (title: string, cat: Category): Skill[] => {
  const s: Skill[] = [];
  if (/文法|grammar/i.test(title)) s.push('grammar');
  if (/読解|reading/i.test(title)) s.push('reading');
  if (/聴解|聞|listening/i.test(title)) s.push('listening');
  if (s.length) return s;
  return isSkill(cat) ? [cat] : ['grammar', 'reading'];
};

function findSection(pages: PageText[], from: number, re: RegExp): number | null {
  for (const p of pages) {
    if (p.n < from) continue;
    if (headLines(p).slice(0, 4).some((l) => l.length <= 24 && re.test(l))) return p.n;
  }
  return null;
}

// ---------------------------------------------------------------- JLPT tests
/** The parts of a JLPT test (each has its own cover page): they become the groups, 問題1… inside them the lessons. */
const EXAM_PARTS: [string, RegExp][] = [
  ['言語知識（文字・語彙）', /^(?:N[1-5]\s*)?(?:言語知識\s*[（(]\s*)?文字\s*[・･·]\s*語彙(?:\s*[)）])?\s*$|言語知識\s*[（(]\s*文字\s*[・･·]\s*語彙/],
  ['言語知識（文法）・読解', /^(?:N[1-5]\s*)?(?:言語知識\s*[（(]\s*)?文法\s*[)）]?\s*[・･·]\s*読解\s*$|言語知識\s*[（(]\s*文法\s*[)）]\s*[・･·]?\s*読解/],
  ['聴解', /^(?:N[1-5]\s*)?聴\s*解\s*$/],
];
/** A listening script / answer key without a 聴解 heading: its pages are dialogues (「男：…」「女：…」, 「1番 正解」). */
const listeningPage = (p: PageText) => p.lines.filter((l) => /^\s*(?:男|女)\s*[:：]|\d\s*番\s*正解/.test(l.text)).length >= 3;
function examParts(pages: PageText[], before: number): { title: string; page: number }[] {
  const out: { title: string; page: number }[] = [];
  for (const [title, re] of EXAM_PARTS) {
    const p = pages.find((x) => x.n < before && headLines(x).slice(0, 8).some((l) => re.test(l.trim()))
      && EXAM_PARTS.filter(([, r]) => x.lines.some((l) => r.test(l.text.trim()))).length === 1); // not the answer sheet
    if (p && !out.some((o) => o.page === p.n)) out.push({ title, page: p.n });
  }
  if (!out.some((o) => o.title === '聴解')) {
    const first = pages.find((x) => x.n < before && x.n > Math.max(0, ...out.map((o) => o.page)) && listeningPage(x));
    if (first) out.push({ title: '聴解', page: first.n });
  }
  return out.sort((a, b) => a.page - b.page);
}

// ---------------------------------------------------------------- structure
interface Start { page: number; label: string; title: string; num: number; group?: string; lesson?: boolean }

function fromOutline(items: OutlineItem[], pageCount: number): { groups: { title: string; page: number }[]; starts: Start[] } | null {
  const ok = items.map((x) => ({ ...x, title: x.title.replace(/\.pdf$/i, '').trim() })).filter((x, i) => x.title && (i === 0 || x.page >= items[i - 1].page));
  if (ok.length < 3) return null;
  const hasKids = ok.some((x, i) => x.depth === 0 && ok[i + 1]?.depth > 0);
  const groups = hasKids ? ok.filter((x) => x.depth === 0).map((x) => ({ title: x.title, page: x.page })) : [];
  const leaves = hasKids ? ok.filter((x) => x.depth === 1) : ok.filter((x) => x.depth === 0);
  // bookmarks on (almost) every page are page numbers of a scan, not lessons
  if (leaves.length < 3 || leaves.length > pageCount * 0.5) return null;
  const starts = leaves.map((x, i): Start => {
    const pat = PATTERNS.find((p) => p.level === 'unit' && p.re.test(x.title));
    const m = pat ? matchNum(pat, x.title) : null;
    const tail = /^(\D{1,12}?)\s*(\d{1,3})$/.exec(x.title); // "bai 3", "Lesson3"
    if (!m && tail) return { page: x.page, label: tail[2], title: x.title, num: Number(tail[2]) };
    return { page: x.page, label: m?.label ?? String(i + 1), title: cleanTitle(m ? m.rest : x.title) || x.title, num: m?.num ?? i + 1, lesson: !!m };
  });
  // bookmarks before the first real lesson (cover, preface, how to use, contents) are front matter
  const first = starts.findIndex((x) => x.lesson);
  if (first > 0) starts.slice(0, first).forEach((x) => { x.group = 'front'; });
  return { groups, starts };
}

/** One way to write a lesson label, whatever the scan shows (「2課」 → 「第2課」). */
const LABEL: Record<string, (n: number) => string> = {
  week: (n) => `第${n}週`, part: (n) => `第${n}部`, day: (n) => `${n}日目`, ka: (n) => `第${n}課`, kai: (n) => `第${n}回`,
  sho: (n) => `第${n}章`, unit: (n) => `Unit ${n}`, mondai: (n) => `問題${n}`,
};

function fromHeadings(pages: PageText[], ocr = false): { groups: { title: string; page: number }[]; starts: Start[]; toc: number[]; word: string } | null {
  // table-of-contents pages mention many lessons at once — they are used for titles, never as lesson starts
  const toc = pages.filter((p) => PATTERNS.some((pat) => new Set(p.lines.map((l) => matchNum(pat, l.text)?.num).filter((x) => x !== undefined)).size >= 3)).map((p) => p.n);
  const tocTitles = new Map<string, string>();
  for (const p of pages.filter((x) => toc.includes(x.n))) {
    for (const l of p.lines) {
      for (const pat of PATTERNS) {
        const m = matchNum(pat, l.text);
        const title = m && cleanTitle(m.rest);
        if (m && title && !tocTitles.has(`${pat.key}${m.num}`)) tocTitles.set(`${pat.key}${m.num}`, title);
      }
    }
  }
  const hits = (pat: Pattern) => {
    const out: Start[] = [];
    for (const p of pages) {
      if (toc.includes(p.n)) continue;
      const lines = headLines(p);
      for (let i = 0; i < lines.length; i++) {
        const m = matchNum(pat, lines[i]);
        if (!m) continue;
        if (out.length && out[out.length - 1].num === m.num) break; // the same lesson continues
        const next = lines[i + 1] && lines[i + 1].length <= 40 && !PATTERNS.some((q) => q.re.test(lines[i + 1])) ? lines[i + 1] : '';
        const own = cleanTitle(m.rest), after = cleanTitle(next);
        const toc = tocTitles.get(`${pat.key}${m.num}`);
        out.push({ page: p.n, num: m.num, label: LABEL[pat.key]?.(m.num) ?? m.label,
          title: ocr ? (toc ?? '') : (notTitle(own) ? '' : own) || toc || (notTitle(after) ? '' : after) });
        break;
      }
    }
    // a number going backwards that nothing continues (…13, 14, 「3課」 in an example sentence) is not a lesson
    return out.filter((s, i) => !(i && s.num < out[i - 1].num && out[i + 1]?.num !== s.num + 1));
  };
  // 問題N are a book's exercises: lessons only when the book has no other headings (JLPT tests)
  const unitPats = PATTERNS.filter((p) => p.level === 'unit').map((p) => ({ p, h: hits(p) }))
    .sort((a, b) => Number(a.p.key === 'mondai' && b.h.length >= 3) - Number(b.p.key === 'mondai' && a.h.length >= 3) || b.h.length - a.h.length);
  const groupPats = PATTERNS.filter((p) => p.level === 'group').map((p) => ({ p, h: hits(p) })).sort((a, b) => b.h.length - a.h.length);
  let best = unitPats[0];
  let groups: { title: string; page: number }[] = [];
  if (groupPats[0].h.length >= 2) {
    if (best.h.length < 3) best = groupPats[0]; // only weeks/parts → they are the lessons
    else groups = groupPats[0].h.map((g) => ({ title: [g.label, g.title].filter(Boolean).join('　'), page: g.page }));
  }
  if (best.h.length < 3) return null;
  return { groups, starts: best.h, toc, word: best.p.word };
}

function guide(pages: PageText[], until: number): { pages?: [number, number]; tips: string[] } {
  const re = /使い方|本書の構成|学習の進め方|本書の特長|How to use|To the learner|はじめに/i;
  // prefer "how to use" over a general preface
  const cands = pages.filter((p) => p.n <= Math.max(until, 12) && headLines(p).some((l) => re.test(l)));
  const start = cands.find((p) => headLines(p).some((l) => /使い方|How to use|学習の進め方/i.test(l))) ?? cands[0];
  if (!start) return { tips: [] };
  const end = Math.min(start.n + 3, Math.max(start.n, until));
  const text = pages.filter((p) => p.n >= start.n && p.n <= end).map(allText).join('');
  const tips = text.split(/(?<=[。．!?！？])/).map((s) => s.replace(/\s+/g, '').trim())
    .filter((s) => s.length >= 12 && s.length <= 140 && /ましょう|ください|おすすめ|しよう|1日|一日|分|週間|繰り返|復習|まず|最後に/.test(s));
  return { pages: [start.n, end], tips: [...new Set(tips)].slice(0, 8) };
}

function points(pages: PageText[], a: number, b: number): string[] {
  const out = new Set<string>();
  for (const p of pages) {
    if (p.n < a || p.n > b) continue;
    for (const l of p.lines) {
      const m = /^[～〜]\s*([^\s。、]{1,14})$/.exec(l.text) ?? /^\d{1,2}\s*[.．]?\s*[～〜]\s*([^\s。、]{1,14})$/.exec(l.text);
      if (m) out.add(`～${m[1]}`);
    }
  }
  return [...out].slice(0, 12);
}

// ---------------------------------------------------------------- audio placement
/** The file's own name as books print it next to an exercise: "N3-12.mp3" → 「N3-12」「N3‐12」「N3_12」. */
function nameRe(name: string): RegExp | null {
  const m = /^([A-Za-zＡ-Ｚ]+[0-9]?)[\s_\-－–‐ー]*0*(\d{1,3})$/.exec(name.replace(/\.[^.]+$/, '').trim());
  return m ? new RegExp(`(?<![A-Za-z])${m[1]}\\s*[-－–‐ー_]?\\s*0*${m[2]}(?![0-9])`) : null;
}

function mentionRe(id: string): RegExp {
  const [a, b] = id.replace(/_\d+$/, '').split('-').map((x) => String(Number(x)));
  if (b !== undefined) return new RegExp(`(?<![\\d.])0?${a}\\s*[-－–‐_]\\s*0?${b}(?![\\d])`);
  return new RegExp(`(?:CD|ＣＤ|トラック|Track|TRACK|track|♪|🎧|🔊|音声|No\\.?)\\s*0?${a}(?!\\d)`);
}

// what kind of recording a track is, from words in its file name or in the line of the book that mentions it
const KIND_WORDS: [string, RegExp][] = [
  ['listening', /聴解|ちょうかい|choukai|chokai|chōkai|listening|聞き取り|kikitori|問題\s*\d|mondai/i],
  ['dialogue', /会話|かいわ|kaiwa|dialog|conversation/i],
  ['exercise', /練習|れんしゅう|renshu|exercise|drill|practice|ドリル/i],
  ['words', /単語|たんご|語彙|tango|goi|vocab|words?\b/i],
  ['grammar', /例文|文型|文法|reibun|bunkei|bunpou?|grammar/i],
  ['reading', /本文|ほんぶん|honbun|読解|dokkai|reading|text|朗読|スクリプト/i],
];
export function guessKind(...texts: string[]): string | null {
  for (const t of texts) for (const [kind, re] of KIND_WORDS) if (t && re.test(t)) return kind;
  return null;
}
export function examLabel(id: string): string | undefined {
  const m = /^(\d+)-(\d+)$/.exec(id);
  if (!m) return undefined;
  const n = Number(m[1]), q = Number(m[2]);
  return n === 0 ? '聴解・はじめに' : q === 0 ? `聴解 問題${n}・説明と例` : `聴解 問題${n}・${q}番`;
}

/** `listen`: a test's listening lessons — its tracks (1-03 = 問題1 3番) go there by number, never by a page mention. */
function placeTracks(src: Source, units: Unit[], script?: [number, number], listen?: Unit[], category?: Category) {
  const inScript = (p: number) => !!script && p >= script[0] && p <= script[1];
  let placed = 0;
  const loose: Track[] = [];
  for (const a of src.audio) {
    const tr: Track = { id: a.id, file: a.file, kind: 'listening', tag: a.name, lesson: Number(a.id.split('-')[0]) || 0, duration: a.duration, segments: a.segments };
    if (listen) {
      tr.label = examLabel(tr.id);
      const unit = listen.find((u) => toNum((/[0-9０-９]+|[一二三四五六七八九十]+/.exec(u.label) ?? [''])[0]) === tr.lesson) ?? listen[0];
      (unit.tracks ??= []).push(tr); placed++;
      continue;
    }
    const re = mentionRe(a.id);
    const byName = nameRe(a.name);
    const said = (t: string) => re.test(t) || !!byName?.test(t);
    const pages = src.pages.filter((p) => p.lines.some((l) => said(l.text))).map((p) => p.n);
    const task = pages.find((p) => !inScript(p) && units.some((u) => p >= u.pages[0] && p <= u.pages[1] && u.id !== 'INTRO'));
    const sp = pages.find(inScript);
    if (sp) {
      tr.scriptPage = sp;
      const lines = src.pages[sp - 1].lines.map((l) => l.text);
      const i = lines.findIndex((l) => re.test(l));
      const body = lines.slice(i + 1).filter((l) => /[぀-ヿ一-鿿]/.test(l));
      const end = body.findIndex((l) => src.audio.some((o) => o.id !== a.id && mentionRe(o.id).test(l)));
      const text = body.slice(0, end < 0 ? 40 : end).join('\n');
      if (text.length > 20) tr.script = text;
    }
    let unit = task ? units.find((u) => task >= u.pages[0] && task <= u.pages[1]) : undefined;
    if (task) tr.page = task;
    // the kind: the file name first (聴解_03.mp3, kaiwa-2.mp3), then the line of the book that mentions the track
    const mention = task ? src.pages[task - 1].lines.map((l) => l.text).findIndex((l) => said(l)) : -1;
    const near = task && mention >= 0 ? src.pages[task - 1].lines.slice(Math.max(0, mention - 2), mention + 1).map((l) => l.text).join(' ') : '';
    tr.kind = guessKind(a.name, near) ?? (category === 'vocab' ? 'words' : tr.kind);
    if (!unit && tr.lesson) unit = units.find((u) => /\d/.test(u.label) && toNum((/[0-9０-９]+|[一二三四五六七八九十]+/.exec(u.label) ?? [''])[0]) === tr.lesson && u.id.startsWith('U'));
    if (unit) { (unit.tracks ??= []).push(tr); placed++; } else loose.push(tr);
  }
  return { placed, loose };
}

// ---------------------------------------------------------------- main
export function analyze(src: Source): { book: Book; report: Report } {
  const n = src.pageCount;
  // a scan (or a partly scanned book): most pages have no text layer
  // …or a text layer that is garbage (a bad OCR made earlier: 「H*ffiHtffiA?」): almost no Japanese in it
  const jp = src.pages.reduce((a, p) => a + p.lines.reduce((b, l) => b + (l.text.match(/[ぁ-ゟァ-ヿ一-鿿]/g)?.length ?? 0), 0), 0);
  const scanned = src.pages.filter((p) => p.chars >= 20).length < n * 0.5 || jp < src.pages.reduce((a, p) => a + p.chars, 0) * 0.15;
  const head = [src.fileName, src.title ?? ''].join(' ');
  const firstText = src.pages.slice(0, 12).map(allText).join('\n');
  const category = guessCategory(head, firstText, src.audio.length > 0);
  const level = guessLevel(head) || guessLevel(firstText);

  const ansStart = findSection(src.pages, Math.floor(n * 0.55), /^(解答|正解|答え|解答・解説|解答と解説|Answers?|Answer key)/i);
  const scrStart = findSection(src.pages, Math.floor(n * 0.5), /スクリプト|Script|聴解スクリプト|音声スクリプト/i);
  const backStart = Math.min(ansStart ?? n + 1, scrStart ?? n + 1);
  const answerPages: [number, number] | undefined = ansStart ? [ansStart, scrStart && scrStart > ansStart ? scrStart - 1 : n] : undefined;
  const scriptPages: [number, number] | undefined = scrStart ? [scrStart, ansStart && ansStart > scrStart ? ansStart - 1 : n] : undefined;

  let method: Method = 'chunks';
  let found: { groups: { title: string; page: number }[]; starts: Start[]; toc?: number[]; word?: string } | null = fromOutline(src.outline, n);
  if (found) method = 'outline';
  else if ((found = fromHeadings(src.pages, src.ocr))) method = 'headings';
  const parts = category === 'exam' ? examParts(src.pages, backStart) : [];
  if (parts.length >= 2) { // a test: its parts are the lessons (問題1… are only the tasks inside them)
    found = { groups: [], starts: parts.map((g, i) => ({ page: g.page, num: i + 1, label: g.title, title: g.title })) };
    method = 'headings';
  }
  let starts = (found?.starts ?? []).filter((s) => s.page < backStart);
  if (starts.length < 2) {
    method = 'chunks';
    const last = backStart - 1;
    const per = Math.max(2, Math.round(last / 20));
    starts = [];
    for (let p = 1, i = 1; p <= last; p += per, i++) starts.push({ page: p, num: i, label: String(i), title: `${p}–${Math.min(last, p + per - 1)}` });
  }

  const unitOf = (s: Start, end: number, i: number): Unit => {
    const skills = skillsFor(s.title + (s.group ?? ''), category);
    const u: Unit = { id: `U${String(i + 1).padStart(2, '0')}`, label: s.label, title: s.title || s.label, pages: [s.page, Math.max(s.page, end)], skills };
    if (skills.includes('grammar')) { const pts = points(src.pages, s.page, end); if (pts.length) u.points = pts; }
    return u;
  };
  const all0 = starts.map((s, i) => unitOf(s, (starts[i + 1]?.page ?? backStart) - 1, i));
  const front = all0.filter((_, i) => starts[i].group === 'front').map((u) => ({ ...u, skills: [] as Skill[] }));
  const units = all0.filter((_, i) => starts[i].group !== 'front');
  const gStarts = (found?.groups ?? []).filter((g) => g.page < backStart);
  const groups: BookGroup[] = [];
  if (front.length) groups.push({ title: 'はじめに', units: front });
  else if (starts[0].page > 1) groups.push({ title: 'はじめに', units: [{ id: 'INTRO', label: '0', title: src.title || 'はじめに', pages: [1, starts[0].page - 1], skills: [] }] });
  if (gStarts.length >= 2) {
    gStarts.forEach((g, gi) => {
      const to = gStarts[gi + 1]?.page ?? Infinity;
      const list = units.filter((u) => u.pages[0] >= (gi === 0 ? 0 : g.page) && u.pages[0] < to);
      if (list.length) groups.push({ title: g.title, units: list });
    });
  } else groups.push({ title: src.title || src.fileName.replace(/\.pdf$/i, ''), units });
  const back: Unit[] = [];
  if (answerPages) back.push({ id: 'KEY', label: '解答', title: '解答', pages: answerPages, skills: [] });
  if (scriptPages) back.push({ id: 'SCRIPT', label: 'スクリプト', title: 'スクリプト', pages: scriptPages, skills: ['listening'] });
  if (back.length) groups.push({ title: '付録', units: back });

  const all = groups.flatMap((g) => g.units);
  const listen = groups.find((g) => /聴解/.test(g.title))?.units ?? all.filter((u) => /聴解/.test(u.title));
  const { placed, loose } = placeTracks(src, all, scriptPages, category === 'exam' && listen.length ? listen : undefined, category);
  if (loose.length) groups.push({ title: '🎧 Audio', units: [{ id: 'AUDIO', label: '🎧', title: 'Audio', pages: [1, 1], skills: ['listening'], tracks: loose }] });
  for (const u of all) if (u.tracks?.length && !u.skills.includes('listening')) u.skills = [...u.skills, 'listening'];

  const g = guide(src.pages, (units[0]?.pages[0] ?? starts[0].page) - 1);
  const title = (src.title && src.title.length > 2 ? src.title : src.fileName.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ')).trim();
  const book: Book = {
    id: '', series: 'my', seriesTitle: '', title, titleEn: '', level: level || 'N3', category,
    skills: [...new Set(all.flatMap((u) => u.skills))].filter(Boolean) as Skill[], publisher: '', unitWord: found?.word ?? '',
    pageCount: n, pageRatio: Math.round(src.pageRatio * 10000) / 10000, answerPages, groups,
    guide: g.pages ? { pages: g.pages, tips: g.tips } : undefined, source: 'import',
  };
  if (!book.skills.length) book.skills = [isSkill(category) ? category : 'reading'];
  return { book, report: { method, scanned, units: units.length, tocPages: found?.toc ?? [], tracks: src.audio.length, tracksPlaced: placed, answerPages, guidePages: g.pages } };
}

// ---------------------------------------------------------------- AI
/** A compact description of the book for Claude: outline, headings of every page, first pages, audio, the draft. */
export function digest(src: Source, draft: Book): string {
  const parts = [`FILE: ${src.fileName}`, `PDF TITLE: ${src.title ?? ''}`, `PAGES: ${src.pageCount}`];
  if (src.outline.length) parts.push('OUTLINE (PDF page, depth, title):', ...src.outline.slice(0, 400).map((o) => `p${o.page} [${o.depth}] ${o.title}`));
  parts.push('PAGE HEADINGS (PDF page: top lines | larger text):');
  for (const p of src.pages) {
    const h = headLines(p).slice(0, 6).join(' | ').slice(0, 220);
    if (h) parts.push(`p${p.n}: ${h}`);
  }
  parts.push('FIRST PAGES (full text):');
  for (const p of src.pages.slice(0, 14)) parts.push(`--- p${p.n}\n${allText(p).slice(0, 1800)}`);
  if (src.audio.length) {
    parts.push('AUDIO FILES (track id ← file name; pages where the id is mentioned):');
    for (const a of src.audio) {
      const re = mentionRe(a.id);
      const at = src.pages.filter((p) => p.lines.some((l) => re.test(l.text))).map((p) => p.n).slice(0, 8);
      parts.push(`${a.id} ← ${a.name} (${Math.round(a.duration)} s)${at.length ? ` mentioned on p${at.join(', p')}` : ''}`);
    }
  }
  parts.push('HEURISTIC DRAFT (may be wrong):', JSON.stringify(draft.groups.map((g) => ({ g: g.title, u: g.units.map((u) => [u.label, u.title, u.pages[0], u.pages[1]]) }))));
  return parts.join('\n').slice(0, 380_000);
}

/** Pages to show Claude as images when the PDF has no text layer: the beginning (contents) + a sample of the rest. */
export function samplePages(n: number): number[] {
  const set = new Set<number>();
  for (let p = 1; p <= Math.min(16, n); p++) set.add(p);
  const step = Math.max(1, Math.floor(n / 20));
  for (let p = 17; p <= n && set.size < 36; p += step) set.add(p);
  return [...set];
}

export function mergeAI(draft: Book, ai: AIBook, src: Source): { book: Book; report: Partial<Report> } {
  const n = src.pageCount;
  const clamp = (p: number) => Math.max(1, Math.min(n, Math.round(p) || 1));
  const tracks = new Map(draft.groups.flatMap((g) => g.units).flatMap((u) => u.tracks ?? []).map((t) => [t.id, t]));
  const used = new Set<string>();
  let k = 0;
  const groups: BookGroup[] = ai.groups.map((g) => ({
    title: g.title,
    units: g.units.filter((u) => u.first_page >= 1 && u.first_page <= n).map((u) => {
      const a = clamp(u.first_page), b = Math.max(a, clamp(u.last_page));
      const unit: Unit = { id: `U${String(++k).padStart(2, '0')}`, label: u.label, title: u.title, pages: [a, b], skills: u.skills.filter((s): s is Skill => ['grammar', 'reading', 'listening'].includes(s)) };
      if (u.points.length) unit.points = u.points.slice(0, 12);
      const tr = u.tracks.map((id) => tracks.get(id)).filter((t): t is Track => !!t && !used.has(t.id));
      tr.forEach((t) => used.add(t.id));
      if (tr.length) unit.tracks = tr;
      return unit;
    }),
  })).filter((g) => g.units.length);
  if (!groups.length) return { book: draft, report: {} };
  // tracks the AI did not place stay where the offline analyzer put them (by page), or in the audio group
  const all = groups.flatMap((g) => g.units);
  const loose: Track[] = [];
  for (const t of tracks.values()) {
    if (used.has(t.id)) continue;
    const u = t.page ? all.find((x) => t.page! >= x.pages[0] && t.page! <= x.pages[1]) : undefined;
    if (u) (u.tracks ??= []).push(t); else loose.push(t);
  }
  if (loose.length) groups.push({ title: '🎧 Audio', units: [{ id: 'AUDIO', label: '🎧', title: 'Audio', pages: [1, 1], skills: ['listening'], tracks: loose }] });
  const cat = (['grammar', 'reading', 'listening', 'exam'] as Category[]).includes(ai.category as Category) ? ai.category as Category : draft.category;
  const book: Book = {
    ...draft, title: ai.title || draft.title, titleEn: ai.title_en || draft.titleEn, level: ai.level || draft.level, category: cat,
    unitWord: ai.unit_word || draft.unitWord, groups,
    answerPages: ai.answer_pages.length === 2 ? [clamp(ai.answer_pages[0]), clamp(ai.answer_pages[1])] : draft.answerPages,
    skills: [...new Set(all.flatMap((u) => u.skills))],
    guide: { ...draft.guide, summary: ai.method.summary, steps: ai.method.steps, schedule: ai.method.schedule },
  };
  if (!book.skills.length) book.skills = draft.skills;
  return { book, report: { method: 'ai', units: all.length, aiNotes: ai.notes, aiWarnings: ai.warnings ?? [] } };
}
