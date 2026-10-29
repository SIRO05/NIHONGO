import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { Loading } from '@/components/Loading';
import { useActivity } from '@/hooks/studyTimer';
import { CardMaker, LessonFinder } from '@/modules/importer/CardMaker';
import { OldMarks } from '@/modules/importer/OldMarks';
import { useT, type TKey } from '@/i18n';
import { audioCheckStatus, patchImport, startAudioCheck, type AudioCheck } from '@/lib/imports';
import { allUnits, bookAsset, CATEGORIES, invalidateLibrary, isSkill, LEVELS, SKILLS, sectionOf, useBook, useHiddenBooks, useLibrary, type Book, type BookSummary, type Skill } from '@/lib/books';
import { useAuth } from '@/store/auth';
import { useStudy, type LastVisit, type UnitState } from '@/store/studyState';
import { Icon } from '@/components/Icon';

function useBookProgress() {
  const items = useStudy((s) => s.items);
  return (bookId: string) => {
    let done = 0, doing = 0;
    for (const [k, v] of Object.entries(items)) {
      if (!k.startsWith(`u:${bookId}:`) || !v.value) continue;
      const st = (v.value as UnitState).status;
      if (st === 'done') done++;
      else if (st === 'doing') doing++;
    }
    return { done, doing };
  };
}

function BookCard({ b, hidden }: { b: BookSummary; hidden?: boolean }) {
  const t = useT();
  const prog = useBookProgress()(b.id);
  const skill = isSkill(b.category) ? `?skill=${b.category}` : '';
  return (
    <Link to={`/book/${b.id}${skill}`} className="card book-card" style={hidden ? { opacity: 0.55 } : undefined}>
      {b.cover && <img className="book-cover" src={bookAsset(b.id, b.cover)} alt="" loading="lazy" />}
      <div className="stack" style={{ gap: 6, flex: 1, minWidth: 0 }}>
        <div className="row" style={{ gap: 6 }}>
          <span className="chip">{b.level}{b.cefr ? ` · ${b.cefr}` : ''}</span>
          {b.free && <span className="chip good">{t('lib.free')}</span>}
          <SourceChip b={b} />
          {hidden && <span className="chip bad">{t('lib.hidden')}</span>}
        </div>
        <h3 className="jp">{b.title}</h3>
        {b.titleEn && <div className="small muted">{b.titleEn}</div>}
        {(b.seriesTitle || b.publisher) && <div className="small muted">{[b.seriesTitle, b.publisher].filter(Boolean).join(' · ')}</div>}
        <div className="small">{t('lib.units', { n: b.units })}{b.tracks ? ` · ${t('lib.tracks', { n: b.tracks })}` : ''}</div>
        <div className="bar"><span className="known" style={{ width: `${(prog.done / Math.max(1, b.units)) * 100}%` }} /><span className="learning" style={{ width: `${(prog.doing / Math.max(1, b.units)) * 100}%` }} /></div>
        <div className="small muted">{t('book.progress', { done: prog.done, total: b.units })}</div>
      </div>
    </Link>
  );
}

function SourceChip({ b }: { b: { source?: string; mine?: boolean; owner?: { name: string } } }) {
  const t = useT();
  if (b.source !== 'import') return null;
  return <span className="chip warn">{b.mine ? <><Icon n="download" /> {t('imp.mine')}</> : <><Icon n="teacher" /> {t('imp.fromTeacher', { name: b.owner?.name ?? '' })}</>}</span>;
}

/** «Import a textbook» — shown in every library section. */
function ImportButton() {
  const t = useT();
  return <Link to="/import" className="btn"><Icon n="download" /> {t('imp.import')}</Link>;
}

/** Library index without the books an admin has hidden (admins still see them, marked). */
function useVisibleBooks() {
  const lib = useLibrary();
  const hidden = useHiddenBooks();
  const isAdmin = useAuth((s) => s.user?.role === 'admin');
  const hiddenSet = useMemo(() => new Set(hidden.data ?? []), [hidden.data]);
  const books = useMemo(() => (lib.data ?? []).filter((b) => isAdmin || !hiddenSet.has(b.id)), [lib.data, hiddenSet, isAdmin]);
  return { books, ready: !!lib.data, error: lib.error, hiddenSet };
}

function LevelTabs({ level, setLevel }: { level: string; setLevel: (l: string) => void }) {
  const t = useT();
  return (
    <div className="tabs">
      {['all', ...LEVELS].map((l) => <button key={l} className={level === l ? 'active' : ''} onClick={() => setLevel(l)}>{l === 'all' ? t('lib.allLevels') : l}</button>)}
    </div>
  );
}

function ContinueNotice() {
  const t = useT();
  const lib = useLibrary();
  const last = useStudy((s) => s.items.last?.value as LastVisit | undefined);
  const lastBook = last && lib.data?.find((b) => b.id === last.book);
  if (!lastBook || !last) return null;
  return (
    <Link to={`/book/${last.book}/${last.unit}?skill=${last.skill}`} className="notice">
      <span style={{ fontSize: 22 }}><Icon n="play" /></span>
      <b>{t('lib.continue', { title: `${lastBook.title} · ${last.unit}` })}</b>
    </Link>
  );
}

/** /study/:skill — only the textbooks of this section (grammar, reading or listening). Books never mix. */
export function LibraryPage() {
  const { skill = 'grammar' } = useParams<{ skill: Skill }>();
  const t = useT();
  const { books: all, ready, error, hiddenSet } = useVisibleBooks();
  const [level, setLevel] = useState<string>('all');
  useActivity(skill as Skill);
  const books = all.filter((b) => b.category === skill && (level === 'all' || b.level === level));

  return (
    <div className="stack" style={{ gap: 22 }}>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div>
          <h1>{t(`skill.${skill}` as TKey)}</h1>
          <p className="muted" style={{ margin: '6px 0 0' }}>{t(`skill.${skill}.desc` as TKey)}</p>
        </div>
        <div className="spacer" />
        <ImportButton />
        <Link to="/method" className="btn"><Icon n="book" /> {t('lib.method')}</Link>
        <Link to="/review" className="btn primary"><Icon n="repeat" /> {t('nav.review')}</Link>
      </div>
      <div className="row">
        <div className="tabs">
          {SKILLS.map((s) => <Link key={s} to={`/study/${s}`} className={`tab-link ${s === skill ? 'active' : ''}`}>{t(`nav.${s}` as TKey)}</Link>)}
          <Link to="/library" className="tab-link">{t('nav.library')}</Link>
        </div>
        <div className="spacer" />
        <LevelTabs level={level} setLevel={setLevel} />
      </div>
      <ContinueNotice />
      <p className="muted small" style={{ margin: 0 }}>{t('lib.chooseBook')}</p>
      {!ready ? <div className="empty">{error ? t('lib.missing') : t('common.loading')}</div>
        : books.length === 0 ? <div className="card empty">{t('lib.empty')}</div>
        : <div className="grid cols-2">{books.map((b) => <BookCard key={b.id} b={b} hidden={hiddenSet.has(b.id)} />)}</div>}
      {skill === 'listening' && ready && <Link to="/library#exam" className="notice"><span style={{ fontSize: 22 }}><Icon n="file" /></span><span>{t('lib.listeningExam')}</span></Link>}
    </div>
  );
}

/** /library — every available textbook, grouped by section. */
export function AllBooksPage() {
  const t = useT();
  const { books, ready, error, hiddenSet } = useVisibleBooks();
  const [level, setLevel] = useState<string>('all');
  useActivity('other');
  const shown = books.filter((b) => level === 'all' || b.level === level);
  const { hash } = useLocation();
  useEffect(() => { if (ready && hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth' }); }, [ready, hash]);
  return (
    <div className="stack" style={{ gap: 22 }}>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div>
          <h1>{t('lib.allTitle')}</h1>
          <p className="muted" style={{ margin: '6px 0 0' }}>{t('lib.allDesc')}</p>
        </div>
        <div className="spacer" />
        <ImportButton />
        <LevelTabs level={level} setLevel={setLevel} />
      </div>
      <ContinueNotice />
      {!ready ? <div className="empty">{error ? t('lib.missing') : t('common.loading')}</div>
        : CATEGORIES.map((c) => {
          const list = shown.filter((b) => (b.category ?? 'exam') === c);
          if (!list.length) return null;
          return (
            <section key={c} id={c} className="stack" style={{ gap: 12 }}>
              <div className="row">
                <h2>{t(`cat.${c}` as TKey)} <span className="muted small">· {list.length}</span></h2>
                <div className="spacer" />
                {c === 'exam' && <Link to="/tests" className="btn sm ghost">{t('lib.openSection')} →</Link>}
                {isSkill(c) && <Link to={`/study/${c}`} className="btn sm ghost">{t('lib.openSection')} →</Link>}
              </div>
              <p className="muted small" style={{ margin: 0 }}>{t(`cat.${c}.desc` as TKey)}</p>
              <div className="grid cols-2">{list.map((b) => <BookCard key={b.id} b={b} hidden={hiddenSet.has(b.id)} />)}</div>
            </section>
          );
        })}
    </div>
  );
}

/** /book/:bookId — the book's own structure (groups → lessons) with progress per lesson. */
export function BookPage() {
  const { bookId = '' } = useParams();
  const [params] = useSearchParams();
  const t = useT();
  const book = useBook(bookId);
  const items = useStudy((s) => s.items);
  const urlSkill = params.get('skill') as Skill | null;
  const cat = book.data?.category;
  const linkSkill = urlSkill ?? (isSkill(cat) ? cat : null); // exam and word books: each part opens with its own skill
  const skill = linkSkill ?? book.data?.skills[0] ?? 'grammar';
  useActivity(skill);
  if (!book.data) return <Loading error={book.error} />;
  const b = book.data;
  const total = b.groups.reduce((a, g) => a + g.units.length, 0);
  const status = (uid: string) => ((items[`u:${b.id}:${uid}`]?.value as UnitState | undefined)?.status ?? 'new');
  const done = b.groups.flatMap((g) => g.units).filter((u) => status(u.id) === 'done').length;

  return (
    <div className="stack" style={{ gap: 22 }}>
      <div className="crumbs"><Link to={sectionOf(b).to}>{t(sectionOf(b).label as TKey)}</Link> / <span className="jp">{b.title}</span></div>
      <div className="book-hero">
        <img className="book-cover big" src={bookAsset(b.id, 'p/0001.webp')} alt="" />
        <div className="stack" style={{ gap: 8 }}>
          <div className="row" style={{ gap: 6 }}>
            <span className="chip">{b.level}{b.cefr ? ` · ${b.cefr}` : ''}</span>
            {b.skills.map((s) => <span key={s} className="chip gray">{t(`nav.${s}` as TKey)}</span>)}
          </div>
          <h1 className="jp">{b.title}</h1>
          <div className="muted">{b.titleEn}</div>
          {(b.seriesTitle || b.publisher) && <div className="small muted">{t('book.series')}: {[b.seriesTitle, b.publisher].filter(Boolean).join(' · ')}</div>}
          {b.source === 'import' && <div className="row" style={{ gap: 6 }}><SourceChip b={b} /></div>}
          <div className="bar" style={{ maxWidth: 360 }}><span className="known" style={{ width: `${(done / Math.max(1, total)) * 100}%` }} /></div>
          <div className="small muted">{t('book.progress', { done, total })}</div>
          {b.source === 'import' && b.mine && <ImportOwnerTools bookId={b.id} share={b.share} />}
          {b.source === 'import' && b.category === 'vocab' && <OldMarks bookId={b.id} book={b} />}
          {b.source === 'import' && b.mine && chunked(b) && <LessonFinder bookId={b.id} book={b} onDone={() => setTimeout(() => location.reload(), 1500)} />}
          {b.source === 'import' && b.mine && <CardMaker bookId={b.id} book={b} onDone={() => setTimeout(() => location.reload(), 1500)} />}
        </div>
      </div>
      {b.groups.map((g, gi) => (
        <section key={gi} className="stack" style={{ gap: 12 }}>
          <h2 className="jp">{g.title}</h2>
          <div className="grid cols-4">
            {g.units.map((u) => {
              const s = status(u.id);
              return (
                <Link key={u.id} to={`/book/${b.id}/${u.id}${linkSkill ? `?skill=${linkSkill}` : ''}`} className={`card sec-card unit-card ${s}`}>
                  <div className="row"><span className="num">{u.label}</span><div className="spacer" />
                    <span className={`chip ${s === 'done' ? 'good' : s === 'doing' ? 'warn' : 'gray'}`}>{t(`unit.status.${s}`)}</span></div>
                  <div className="ja">{u.title}</div>
                  <div className="row small muted">
                    <span>{t('unit.pages', { a: u.pages[0], b: u.pages[1] })}</span>
                    {u.tracks?.length ? <span><Icon n="headphones" /> {u.tracks.length}</span> : null}
                    {u.test?.length ? <span><Icon n="file" /> {t('test.count', { n: u.test.reduce((s2, x) => s2 + x.items.length, 0) })}</span> : null}
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

/** Owner of an imported book: edit the lessons, share with own classes (teachers). */
function ImportOwnerTools({ bookId, share }: { bookId: string; share?: 'private' | 'class' }) {
  const t = useT();
  const role = useAuth((s) => s.user?.role);
  const [shared, setShared] = useState(share === 'class');
  return (
    <div className="row" style={{ gap: 8 }}>
      <Link to={`/import/edit/${bookId}`} className="btn sm"><Icon n="pencil" /> {t('imp.edit')}</Link>
      <AudioCheckButton bookId={bookId} />
      {(role === 'teacher' || role === 'admin') && (
        <label className="row small" style={{ gap: 6 }} title={t('imp.shareHint')}>
          <input type="checkbox" checked={shared} onChange={(e) => {
            const v = e.target.checked;
            setShared(v);
            patchImport(bookId, { share: v ? 'class' : 'private' }).then(invalidateLibrary, () => setShared(!v));
          }} /> <Icon n="teacher" /> {t('imp.share')}
        </label>
      )}
    </div>
  );
}

/** «🤖 Check the audio»: the server hears every track (what it is: text / 聴解 / dialogue…) and every word and example
 *  (does it say what is written? repaired if not). Runs in the background; the page reloads with the result. */
function AudioCheckButton({ bookId }: { bookId: string }) {
  const t = useT();
  const [st, setSt] = useState<AudioCheck | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (st?.state !== 'running') return;
    const id = setInterval(() => void audioCheckStatus(bookId).then((s) => {
      setSt(s);
      if (s.state === 'done') { invalidateLibrary(); setTimeout(() => location.reload(), 1500); }
    }).catch(() => {}), 4000);
    return () => clearInterval(id);
  }, [st?.state, bookId]);
  return (
    <span className="row small" style={{ gap: 6 }}>
      <button className="btn sm" disabled={st?.state === 'running'} title={t('ac.hint')}
        onClick={() => { setErr(''); startAudioCheck(bookId).then(setSt, (e) => setErr(String(e?.message ?? e))); }}>
        <Icon n="bot" /> {st?.state === 'running' ? t(st.step === 'verify' ? 'ac.verifying' : st.step === 'cuts' ? 'ac.cuts' : st.step === 'tests' ? 'ac.tests' : 'ac.classifying') : t('ac.button')}
      </button>
      {st?.state === 'done' && <span className="muted"><Icon n="check" /> {st.log?.join(' ')}</span>}
      {(st?.state === 'error' || err) && <span className="error-text">{st?.error || err}</span>}
    </span>
  );
}

/** Lessons that are only equal parts of pages ("13–18"): the book was a scan when it was imported. */
const chunked = (b: Book) => { const u = allUnits(b).filter((x) => /^U\d+$/.test(x.id)); return u.length > 2 && u.filter((x) => /^\d+[–-]\d+$/.test(x.title)).length > u.length / 2; };

/** /tests — JLPT tests: the official sample tests and the tests you imported (past exams…), by level. */
export function TestsPage() {
  const t = useT();
  const { books, ready, error, hiddenSet } = useVisibleBooks();
  const [level, setLevel] = useState<string>('all');
  useActivity('other');
  const tests = books.filter((b) => b.category === 'exam' && (level === 'all' || b.level === level));
  const levels = ['N5', 'N4', 'N3', 'N2', 'N1'].filter((l) => tests.some((b) => b.level === l));
  return (
    <div className="stack" style={{ gap: 22 }}>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div>
          <h1><Icon n="file" /> {t('nav.tests')}</h1>
          <p className="muted" style={{ margin: '6px 0 0' }}>{t('tests.desc')}</p>
        </div>
        <div className="spacer" />
        <ImportButton />
        <LevelTabs level={level} setLevel={setLevel} />
      </div>
      {!ready ? <div className="empty">{error ? t('lib.missing') : t('common.loading')}</div>
        : tests.length === 0 ? <div className="card empty">{t('lib.empty')}</div>
        : levels.map((l) => (
          <section key={l} className="stack" style={{ gap: 12 }}>
            <h2>{l}</h2>
            <div className="grid cols-2">{tests.filter((b) => b.level === l).map((b) => <BookCard key={b.id} b={b} hidden={hiddenSet.has(b.id)} />)}</div>
          </section>
        ))}
    </div>
  );
}
