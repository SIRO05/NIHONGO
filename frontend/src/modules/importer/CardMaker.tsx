import { useEffect, useRef, useState } from 'react';
import { useT } from '@/i18n';
import { invalidateLibrary, type Book } from '@/lib/books';
import { loadLevels, loadWords } from '@/lib/content';
import { bookFile, importStatus, ocrStatus, saveStructure, startOcr } from '@/lib/imports';
import { cardKind, hasText, makeCards, ocrLines, textLines, type KanjiInfo, type Line } from './cards';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Text of the pages: the PDF's own text, or (a scan) the server's OCR — started here if needed. */
async function pageText(bookId: string, onOcr: (done: number, total: number) => void): Promise<Line[][]> {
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
  const { share: _s, status: _st, mine: _m, owner: _o, ...clean } = res.book as Book & Record<string, unknown>;
  await saveStructure(bookId, { ...clean, category: 'vocab' } as Book);
  invalidateLibrary();
  return res;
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
        {msg && <span className={`small ${state === 'error' ? 'error-text' : ''}`}>{state === 'done' ? '✅ ' : ''}{msg}</span>}
        {(state === 'idle' || state === 'error') && (
          <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={run}>{has ? `🔄 ${t('mk.remake')}` : `🃏 ${t('mk.make')}`}</button>
        )}
      </span>
    </div>
  );
}
