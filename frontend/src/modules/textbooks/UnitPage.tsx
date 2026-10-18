import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { GuestHint } from '@/components/GuestHint';
import { Loading } from '@/components/Loading';
import { useActivity } from '@/hooks/studyTimer';
import { useT, type TKey } from '@/i18n';
import { allUnits, findUnit, pageUrl, sectionOf, unitPages, useBook, type Skill, type Track } from '@/lib/books';
import { clock } from '@/lib/format';
import { useAuth } from '@/store/auth';
import { useStudy, useUnitState } from '@/store/studyState';
import { AudioPlayer } from './AudioPlayer';
import { AnswerSheet, CardsPanel, MethodSteps, NotesPanel, ReadingTimer } from './UnitTools';

type Tab = 'method' | 'audio' | 'answers' | 'cards' | 'notes' | 'timer';

export function UnitPage() {
  const { bookId = '', unitId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const t = useT();
  const nav = useNavigate();
  const user = useAuth((s) => s.user);
  const book = useBook(bookId);
  const setState = useStudy((s) => s.set);
  const patchUnit = useStudy((s) => s.patchUnit);
  const addCard = useStudy((s) => s.addCard);
  const st = useUnitState(bookId, unitId);
  const unit = book.data ? findUnit(book.data, unitId) : undefined;
  const skill = ((params.get('skill') as Skill) || unit?.skills[0] || book.data?.skills[0] || 'grammar') as Skill;
  const timer = useActivity(skill, `${bookId}:${unitId}`.slice(0, 30));
  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState<number>(0);
  const [trackId, setTrackId] = useState<string | null>(null);
  const tab = (params.get('tab') as Tab) || (skill === 'listening' && unit?.tracks?.length ? 'audio' : 'method');
  const pagesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!unit) return;
    setPage(unit.pages[0]);
    setTrackId(unit.tracks?.[0]?.id ?? null);
    setState('last', { book: bookId, unit: unitId, skill, at: new Date().toISOString() });
    window.scrollTo(0, 0);
  }, [bookId, unitId, unit?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // which page is on screen (for "audio on this page" and new cards)
  useEffect(() => {
    const root = pagesRef.current;
    if (!root || !unit) return;
    const obs = new IntersectionObserver((entries) => {
      const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (vis) setPage(Number((vis.target as HTMLElement).dataset.page));
    }, { threshold: [0.25, 0.5, 0.75] });
    root.querySelectorAll('[data-page]').forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, [unit?.id, zoom]); // eslint-disable-line react-hooks/exhaustive-deps

  const tracksByPage = useMemo(() => {
    const m = new Map<number, Track[]>();
    for (const tr of unit?.tracks ?? []) if (tr.page) m.set(tr.page, [...(m.get(tr.page) ?? []), tr]);
    return m;
  }, [unit]);

  if (!book.data || !unit) return <Loading error={book.error || (!!book.data && !unit)} />;
  const b = book.data;
  const units = allUnits(b);
  const idx = units.findIndex((u) => u.id === unit.id);
  const prev = units[idx - 1], next = units[idx + 1];
  const track = unit.tracks?.find((x) => x.id === trackId) ?? unit.tracks?.[0];
  const pages = unitPages(unit);
  const outside = (p: number) => p < unit.pages[0] || p > unit.pages[1];
  const openPage = (p: number) => {
    if (outside(p)) {
      window.open(pageUrl(b.id, p), '_blank', 'noopener');
      return;
    }
    document.querySelector(`[data-page="${p}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const playTrack = (id: string) => { setTrackId(id); setParams({ skill, tab: 'audio' }, { replace: true }); };
  const tabs: Tab[] = ['method', ...(unit.tracks?.length ? (['audio'] as Tab[]) : []), 'answers', 'cards', 'notes', ...(skill === 'reading' ? (['timer'] as Tab[]) : [])];

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div>
        <div className="crumbs">
          <Link to={sectionOf(b).to}>{t(sectionOf(b).label as TKey)}</Link> /
          <Link to={`/book/${b.id}?skill=${skill}`}><span className="jp">{b.title}</span></Link> / <span>{unit.label}</span>
        </div>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div>
            <div className="row" style={{ gap: 6 }}>
              <span className="chip">{b.level}{b.cefr ? ` · ${b.cefr}` : ''}</span>
              <span className={`chip ${st.status === 'done' ? 'good' : st.status === 'doing' ? 'warn' : 'gray'}`}>{t(`unit.status.${st.status}`)}</span>
              <span className="chip gray">{t('unit.pages', { a: unit.pages[0], b: unit.pages[1] })}</span>
            </div>
            <h1 style={{ marginTop: 8 }}><span className="muted" style={{ fontWeight: 600 }}>{unit.label}</span> <span className="jp">{unit.title}</span></h1>
          </div>
          <div className="spacer" />
          {user && (
            <div className="card stat" style={{ padding: '8px 14px' }}>
              <span>⏱ {t('unit.time')}</span>
              <b style={{ fontSize: 18 }}>{clock(timer.sessionSeconds)}</b>
            </div>
          )}
          {st.status === 'done'
            ? <button className="btn" onClick={() => patchUnit(b.id, unit.id, { status: 'doing' })}>{t('unit.markUndone')}</button>
            : <button className="btn primary" onClick={() => patchUnit(b.id, unit.id, { status: 'done' })}>{t('unit.markDone')}</button>}
        </div>
      </div>
      {!user && <GuestHint compact />}

      <div className="unit-layout">
        <div className="pages-col">
          <div className="pages-toolbar row">
            <span className="small muted">{t('unit.page', { n: page })}</span>
            <div className="spacer" />
            <span className="small muted">{t('unit.zoom')}</span>
            {[0.75, 1, 1.35].map((z) => (
              <button key={z} className={`btn sm ${zoom === z ? 'primary' : ''}`} onClick={() => setZoom(z)}>{Math.round(z * 100)}%</button>
            ))}
          </div>
          <div className="pages" ref={pagesRef} style={{ ['--page-w' as string]: `${zoom * 100}%` }}>
            {pages.map((p) => (
              <div key={p} className="page-wrap" data-page={p}>
                <img src={pageUrl(b.id, p)} alt={t('unit.page', { n: p })} loading="lazy"
                  style={{ aspectRatio: `1 / ${b.pageRatio ?? 1.414}` }} />
                <div className="page-foot">
                  <span className="small muted">{p}</span>
                  {(tracksByPage.get(p) ?? []).map((tr) => (
                    <button key={tr.id} className={`audio-btn ${track?.id === tr.id && tab === 'audio' ? 'playing' : ''}`} onClick={() => playTrack(tr.id)}>
                      ▶ {tr.id} · {t(`kind.${tr.kind}` as TKey)}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <aside className="side-col">
          <div className="card side-card">
            <div className="tabs side-tabs">
              {tabs.map((k) => (
                <button key={k} className={tab === k ? 'active' : ''} onClick={() => setParams({ skill, tab: k }, { replace: true })}>{t(`unit.tab.${k}` as TKey)}</button>
              ))}
            </div>
            <div className="side-body">
              {tab === 'method' && <MethodSteps book={b} unit={unit} skill={skill} />}
              {tab === 'audio' && (unit.tracks?.length && track ? (
                <div className="stack" style={{ gap: 12 }}>
                  <select className="select jp" value={track.id} onChange={(e) => setTrackId(e.target.value)}>
                    {unit.tracks.map((tr) => (
                      <option key={tr.id} value={tr.id}>{tr.id} · {t(`kind.${tr.kind}` as TKey)}{tr.page ? ` · p.${tr.page}` : ''}{tr.script ? ' · 📝' : ''}</option>
                    ))}
                  </select>
                  {track.page && <button className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={() => openPage(track.page!)}>📄 {t('unit.page', { n: track.page })}</button>}
                  <AudioPlayer bookId={b.id} track={track} onOpenPage={openPage} onAddCard={() => addCard({
                    id: `audio-${b.id}-${track.id}`, type: 'audio', front: `🎧 ${b.title} · ${track.id}`,
                    back: track.script ?? '', ref: { book: b.id, unit: unit.id, page: track.page ?? unit.pages[0], track: track.id, skill: 'listening' },
                  })} />
                </div>
              ) : <p className="muted">{t('unit.noAudio')}</p>)}
              {tab === 'answers' && <AnswerSheet book={b} unit={unit} onOpenPage={openPage} />}
              {tab === 'cards' && <CardsPanel book={b} unit={unit} skill={skill} page={page} />}
              {tab === 'notes' && <NotesPanel book={b} unit={unit} />}
              {tab === 'timer' && <ReadingTimer book={b} unit={unit} />}
            </div>
          </div>
        </aside>
      </div>

      <div className="row">
        {prev ? <button className="btn" onClick={() => nav(`/book/${b.id}/${prev.id}?skill=${skill}`)}>← {t('unit.prev')}</button> : <span />}
        <div className="spacer" />
        <Link className="btn ghost" to={`/book/${b.id}?skill=${skill}`}>{b.title}</Link>
        <div className="spacer" />
        {next ? <button className="btn" onClick={() => nav(`/book/${b.id}/${next.id}?skill=${skill}`)}>{t('unit.next')} →</button> : <span />}
      </div>
    </div>
  );
}
