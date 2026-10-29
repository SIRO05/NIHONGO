import { useEffect, useRef, useState } from 'react';
import { useT } from '@/i18n';
import { invalidateLibrary, type Book } from '@/lib/books';
import { loadLevels, loadWords } from '@/lib/content';
import { bookFile, importStatus, ocrStatus, saveStructure, startOcr } from '@/lib/imports';
import { cardKind, hasText, makeCards, ocrLines, textLines, type KanjiInfo, type Line } from './cards';
import { restructure } from './restructure';
import { Icon } from '@/components/Icon';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Text of the pages: the PDF's own text, or (a scan) the server's OCR — started here if needed. */
export async function pageText(bookId: string, onOcr: (done: number, total: number) => void): Promise<Line[][]> {
  const text = await bookFile<string[]>(bookId, 'text.json').catch(() => [] as string[]);
  const own = textLines(text);
  if (hasText(own)) return own;
  if (!(await importStatus()).ocr) throw new Error('no-ocr');
  let st = await startOcr(bookId);
  while (st.running) {
    onOcr(st.done, st.total);
    await wait(1500);
    st = await ocrStatus(bookId);
  }
  if (st.error) throw new Error(st.error);
  onOcr(st.total, st.total);
  return ocrLines((await bookFile<{ pages: [number, number, number, number, string][][] }>(bookId, 'ocr.json')).pages);
}

/** Make the word / kanji cards of a saved book and save the book with them. */
export async function createCards(bookId: string, book: Book, onOcr: (done: number, total: number) => void) {
  const kind = cardKind(book);
  if (!kind) throw new Error('not-a-word-book');
  const pages = await pageText(bookId, onOcr);
  const levels = await loadLevels();
  const words = (await Promise.all(levels.map((l) => loadWords(l.id)))).flat();
  const kanji = await fetch(import.meta.env.BASE_URL + 'content/kanji.json').then((r) => (r.ok ? r.json() as Promise<Record<string, KanjiInfo>> : {}));
  const res = makeCards(book, pages, words, kanji, kind);
  await saveStructure(bookId, { ...strip(res.book), category: 'vocab' });
  invalidateLibrary();
  return res;
}

const strip = (b: Book) => { const { share: _s, status: _st, mine: _m, owner: _o, ...clean } = b as Book & Record<string, unknown>; return clean as Book; };

/** A scanned book: read its pages (OCR) and find its real lessons in that text. Saved; null when nothing better. */
export async function findLessons(bookId: string, book: Book, onOcr: (done: number, total: number) => void): Promise<Book | null> {
  const pages = await pageText(bookId, onOcr);
  const better = restructure(book, pages);
  if (!better) return null;
  await saveStructure(bookId, strip(better));
  invalidateLibrary();
  return better;
}

/** Owner's button on a scanned book: "find the lessons in the recognised text". */
export function LessonFinder({ bookId, book, onDone }: { bookId: string; book: Book; onDone?: (b: Book) => void }) {
  const t = useT();
  const [state, setState] = useState<'idle' | 'ocr' | 'work' | 'done' | 'error'>('idle');
  const [ocr, setOcr] = useState<[number, number]>([0, 0]);
  const [msg, setMsg] = useState('');
  const run = async () => {
    setState('work'); setMsg('');
    try {
      const b = await findLessons(bookId, book, (d, n) => { setState('ocr'); setOcr([d, n]); });
      if (b) { setMsg(t('fl.done', { n: allUnitsCount(b) })); setState('done'); onDone?.(b); } else { setMsg(t('fl.none')); setState('error'); }
    } catch (e) {
      const m = (e as Error).message;
      setMsg(m === 'no-ocr' ? t('mk.noOcr') : `${t('mk.error')}: ${m}`); setState('error');
    }
  };
  return (
    <div className="notice"><span style={{ fontSize: 22 }}><Icon n="search" /></span>
      <span className="stack" style={{ gap: 6 }}>
        <span className="small">{t('fl.hint')}</span>
        {state === 'ocr' && <span className="small">{t('mk.ocr', { done: ocr[0], total: ocr[1] })}</span>}
        {state === 'work' && <span className="small">{t('mk.working')}</span>}
        {msg && <span className={`small ${state === 'error' ? 'error-text' : ''}`}>{state === 'done' ? <><Icon n="done" /> </> : ''}{msg}</span>}
        {(state === 'idle' || state === 'error') && <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={run}><Icon n="search" /> {t('fl.run')}</button>}
      </span>
    </div>
  );
}
const allUnitsCount = (b: Book) => b.groups.reduce((a, g) => a + g.units.filter((u) => /^U\d+$/.test(u.id)).length, 0);

/** After the import of a scan: find the lessons in its text, then (word / kanji books) make the cards — by itself. */
export function AfterImport({ bookId, book, scanned }: { bookId: string; book: Book; scanned: boolean }) {
  const t = useT();
  const [cur, setCur] = useState<Book | null>(scanned ? null : book);
  const [state, setState] = useState(scanned ? 'ocr' : 'done');
  const [ocr, setOcr] = useState<[number, number]>([0, 0]);
  const started = useRef(false);
  useEffect(() => {
    if (!scanned || started.current) return;
    started.current = true;
    importStatus().then((st) => (st.ocr ? findLessons(bookId, book, (d, n) => setOcr([d, n])) : null))
      .then((b) => { setCur(b ?? book); setState(b ? 'found' : 'done'); }, () => { setCur(book); setState('done'); });
  }, [scanned]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!cur) return <div className="notice"><span style={{ fontSize: 22 }}><Icon n="search" /></span><span className="small">{t('fl.auto')} {ocr[1] ? t('mk.ocr', { done: ocr[0], total: ocr[1] }) : ''}</span></div>;
  return (
    <>
      {state === 'found' && <p className="small" style={{ margin: 0 }}><Icon n="done" /> {t('fl.done', { n: allUnitsCount(cur) })}</p>}
      <CardMaker bookId={bookId} book={cur} auto />
    </>
  );
}

/** Owner's button on a word or kanji book: "make the cards" (again), with the OCR progress and the result. */
export function CardMaker({ bookId, book, auto = false, onDone }: { bookId: string; book: Book; auto?: boolean; onDone?: () => void }) {
  const t = useT();
  const [state, setState] = useState<'idle' | 'ocr' | 'work' | 'done' | 'error'>('idle');
  const [ocr, setOcr] = useState<[number, number]>([0, 0]);
  const [msg, setMsg] = useState('');
  const started = useRef(false);
  const kind = cardKind(book);
  const has = book.groups.some((g) => g.units.some((u) => u.words?.some((w) => w.auto)));
  const fromList = book.groups.some((g) => g.units.some((u) => u.words?.some((w) => !w.auto))); // Tango & co: a word list

  const run = async () => {
    started.current = true;
    setState('work'); setMsg('');
    try {
      const r = await createCards(bookId, book, (d, n) => { setState('ocr'); setOcr([d, n]); });
      setMsg(t('mk.made', { w: r.words, k: r.kanji }));
      setState('done');
      onDone?.();
    } catch (e) {
      const m = (e as Error).message;
      setMsg(m === 'no-ocr' ? t('mk.noOcr') : `${t('mk.error')}: ${m}`);
      setState('error');
    }
  };
  useEffect(() => { if (auto && kind && !fromList && !started.current) void run(); }, [auto]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!kind || fromList) return null;

  return (
    <div className="notice"><span style={{ fontSize: 22 }}>🃏</span>
      <span className="stack" style={{ gap: 6 }}>
        <span className="small">{t(kind === 'kanji' ? 'mk.hintKanji' : 'mk.hintWords')}</span>
        {state === 'ocr' && <span className="small">{t('mk.ocr', { done: ocr[0], total: ocr[1] })}</span>}
        {state === 'work' && <span className="small">{t('mk.working')}</span>}
        {msg && <span className={`small ${state === 'error' ? 'error-text' : ''}`}>{state === 'done' ? <><Icon n="done" /> </> : ''}{msg}</span>}
        {(state === 'idle' || state === 'error') && (
          <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={run}>{has ? <><Icon n="refresh" /> {t('mk.remake')}</> : <><Icon n="plus" /> {t('mk.make')}</>}</button>
        )}
      </span>
    </div>
  );
}
