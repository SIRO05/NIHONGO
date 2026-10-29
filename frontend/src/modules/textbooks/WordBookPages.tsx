import { useMemo } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Loading } from '@/components/Loading';
import { ProgressBar } from '@/components/ProgressBar';
import { useActivity, type Activity } from '@/hooks/studyTimer';
import { useT } from '@/i18n';
import { allUnits, bookAsset, useBook, useLibrary, type Book, type BookSummary } from '@/lib/books';
import { bookWords } from '@/lib/bookWords';
import { FlashCards } from '@/modules/kanji/FlashCards';
import { Quiz } from '@/modules/kanji/Quiz';
import { WordList } from '@/modules/kanji/WordList';
import { sectionStats, useProgress } from '@/store/progress';
import { useDictIndex, useShareMarks } from './wordbook';
import { BUILTIN_BOOKS } from '@/lib/builtinBooks';
import { Writing } from '@/modules/kanji/Writing';
import { Icon } from '@/components/Icon';

/**
 * Word books in «Словарь»: the words of your imported word and kanji books (Tango, 総まとめ 語彙/漢字…), lesson by
 * lesson, with the dictionary's cards, list and test. A word that is also in the dictionary has one mark everywhere.
 */
type Tab = 'cards' | 'list' | 'quiz' | 'write';
const ACTIVITY: Record<Tab, Activity> = { cards: 'kanji_cards', list: 'kanji_list', quiz: 'quiz', write: 'kanji_writing' };
const hasWords = (b: Book) => allUnits(b).some((u) => u.words?.length);

/** On the «Словарь» page: the user's word books with their progress. */
export function WordBookList() {
  const t = useT();
  const lib = useLibrary();
  const books = (lib.data ?? []).filter((b) => (b.source === 'import' || BUILTIN_BOOKS.has(b.id)) && b.category === 'vocab');
  if (!books.length) return null;
  return (
    <section className="stack" style={{ gap: 12 }}>
      <h2><Icon n="library" /> {t('wb.title')}</h2>
      <p className="muted small" style={{ margin: 0 }}>{t('wb.desc')}</p>
      <div className="grid cols-2">{books.map((b) => <WordBookCard key={b.id} summary={b} />)}</div>
    </section>
  );
}

function WordBookCard({ summary }: { summary: BookSummary }) {
  const t = useT();
  const book = useBook(summary.id);
  const index = useDictIndex();
  const items = useProgress((s) => s.items);
  useShareMarks(book.data, index);
  const ids = useMemo(() => (book.data && index ? allUnits(book.data).flatMap((u) => bookWords(book.data!, u, index)).map((w) => w.id) : []),
    [book.data, index]);
  const p = sectionStats(items, ids);
  if (book.data && !hasWords(book.data)) return null; // no cards yet: they are made on the book's page
  return (
    <Link to={`/wordbook/${summary.id}`} className="card stack book-card" style={{ gap: 8 }}>
      <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
        {summary.cover && <img className="book-cover" src={bookAsset(summary.id, summary.cover)} alt="" style={{ width: 56 }} />}
        <div className="stack" style={{ gap: 4, minWidth: 0 }}>
          <span className="chip" style={{ alignSelf: 'flex-start' }}>{summary.level}</span>
          <b className="jp">{summary.title}</b>
          <span className="small muted">{t('wb.words', { n: ids.length })}</span>
        </div>
      </div>
      <ProgressBar known={p.known} learning={p.learning} total={p.total} />
      <span className="small muted">{t('level.progress', { known: p.known, total: p.total })}</span>
    </Link>
  );
}

/** /wordbook/:bookId — the book's lessons with their words and progress. */
export function WordBookPage() {
  const { bookId = '' } = useParams();
  const t = useT();
  const book = useBook(bookId);
  const index = useDictIndex();
  const items = useProgress((s) => s.items);
  useActivity('kanji_list', bookId.slice(0, 30));
  useShareMarks(book.data, index);
  if (!book.data || !index) return <Loading error={book.error} />;
  const b = book.data;
  return (
    <div className="stack" style={{ gap: 22 }}>
      <div className="crumbs"><Link to="/levels">{t('nav.levels')}</Link> / <span className="jp">{b.title}</span></div>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div><span className="chip">{b.level}</span><h1 className="jp" style={{ marginTop: 8 }}>{b.title}</h1></div>
        <div className="spacer" />
        <Link className="btn ghost" to={`/book/${b.id}`}><Icon n="book" /> {t('wb.openBook')}</Link>
      </div>
      {b.groups.map((g, gi) => {
        const units = g.units.filter((u) => u.words?.length);
        if (!units.length) return null;
        return (
          <section key={gi} className="stack" style={{ gap: 10 }}>
            <h2 className="jp">{g.title}</h2>
            <div className="grid cols-3">
              {units.map((u) => {
                const p = sectionStats(items, bookWords(b, u, index).map((w) => w.id));
                return (
                  <Link key={u.id} to={`/wordbook/${b.id}/${u.id}`} className="card stack" style={{ gap: 6 }}>
                    <div className="row" style={{ gap: 8 }}><span className="chip gray">{u.label}</span><b className="jp">{u.title}</b></div>
                    <ProgressBar known={p.known} learning={p.learning} total={p.total} />
                    <span className="small muted">{t('level.progress', { known: p.known, total: p.total })}</span>
                  </Link>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** /wordbook/:bookId/:unitId — one lesson's words: cards, list, test (full width), the next and previous lessons. */
export function WordBookUnitPage() {
  const { bookId = '', unitId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'cards';
  const t = useT();
  const nav = useNavigate();
  const book = useBook(bookId);
  const index = useDictIndex();
  const items = useProgress((s) => s.items);
  useActivity(ACTIVITY[tab], `${bookId}:${unitId}`.slice(0, 30));
  useShareMarks(book.data, index);
  const units = useMemo(() => (book.data ? allUnits(book.data).filter((u) => u.words?.length) : []), [book.data]);
  const unit = units.find((u) => u.id === unitId);
  const words = useMemo(() => (book.data && unit && index ? bookWords(book.data, unit, index) : []), [book.data, unit, index]);
  const others = useMemo(() => (book.data && index ? units.flatMap((u) => bookWords(book.data!, u, index)) : []), [book.data, units, index]);
  if (!book.data || !index) return <Loading error={book.error} />;
  if (!unit) return <Loading error />;
  const b = book.data;
  const i = units.indexOf(unit);
  const prev = units[i - 1], next = units[i + 1];
  const p = sectionStats(items, words.map((w) => w.id));
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="crumbs">
        <Link to="/levels">{t('nav.levels')}</Link> / <Link to={`/wordbook/${b.id}`}><span className="jp">{b.title}</span></Link> / <span>{unit.label}</span>
      </div>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div>
          <div className="chip">{b.level} · {unit.label}</div>
          <h1 className="jp" style={{ marginTop: 8 }}>{unit.title}</h1>
        </div>
        <div className="spacer" />
        <Link className="btn ghost" to={`/book/${b.id}/${unit.id}`}><Icon n="book" /> {t('wb.openPages', { a: unit.pages[0], b: unit.pages[1] })}</Link>
      </div>
      <div className="row">
        <div style={{ flex: 1, maxWidth: 360 }}><ProgressBar known={p.known} learning={p.learning} total={p.total} /></div>
        <span className="small muted">{t('level.progress', { known: p.known, total: p.total })}</span>
      </div>
      <div className="tabs" style={{ alignSelf: 'flex-start' }}>
        {(['cards', 'list', 'quiz', 'write'] as Tab[]).map((tb) => (
          <button key={tb} className={tab === tb ? 'active' : ''} onClick={() => setParams({ tab: tb }, { replace: true })}>{t(`section.${tb}`)}</button>
        ))}
      </div>
      {tab === 'cards' && <FlashCards words={words} sectionLabel={() => [unit.label, unit.title]} />}
      {tab === 'list' && <WordList words={words} />}
      {tab === 'quiz' && <Quiz words={words} distractors={others} scope={`${b.id}:${unit.id}`.slice(0, 30)} />}
      {tab === 'write' && <Writing words={words} />}
      <div className="row" style={{ marginTop: 12 }}>
        {prev ? <button className="btn" onClick={() => nav(`/wordbook/${b.id}/${prev.id}?tab=${tab}`)}>← {t('section.prev')}</button> : <span />}
        <div className="spacer" />
        <Link className="btn ghost" to={`/wordbook/${b.id}`}>{t('wb.allLessons')}</Link>
        <div className="spacer" />
        {next ? <button className="btn" onClick={() => nav(`/wordbook/${b.id}/${next.id}?tab=${tab}`)}>{t('section.next')} →</button> : <span />}
      </div>
    </div>
  );
}
