import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { GuestHint } from '@/components/GuestHint';
import { ImageViewer, usePinchZoom, ZoomControls } from '@/components/Zoom';
import { stopSound } from '@/components/AudioButton';
import { Loading } from '@/components/Loading';
import { useActivity } from '@/hooks/studyTimer';
import { useT, type TKey } from '@/i18n';
import { allUnits, findUnit, pageUrl, sectionOf, type Skill, type Track, TRACK_KINDS, trackFix, trackTitle, unitPages, useBook } from '@/lib/books';
import { clock } from '@/lib/format';
import { useAuth } from '@/store/auth';
import { useStudy, useUnitState } from '@/store/studyState';
import { AudioPlayer } from './AudioPlayer';
import { TestPanel } from './TestPanel';
import { TestDraftPanel } from './TestDraftPanel';
import { AnswerSheet, CardsPanel, MethodSteps, NotesPanel, ReadingTimer } from './UnitTools';
import { WordsPanel } from './WordsPanel';
import { PORTABLE } from '@/lib/portable';
import { mmss } from '@/lib/audioFixes';
import { Icon, IconText } from '@/components/Icon';

type Tab = 'words' | 'test' | 'check' | 'method' | 'audio' | 'answers' | 'cards' | 'notes' | 'timer';

export function UnitPage() {
  const { bookId = '', unitId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const t = useT();
  const nav = useNavigate();
  const user = useAuth((s) => s.user);
  const [ver, setVer] = useState(0); // the book saved here (a test confirmed): loaded again
  const book = useBook(bookId, ver);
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
  const [autoStart, setAutoStart] = useState(false); // the track was switched by 「подряд」: play it at once
  const [viewer, setViewer] = useState<number | null>(null); // page open full screen
  const [sheet, setSheet] = useState(false); // phones: the tools panel is a bottom sheet
  const tab = (params.get('tab') as Tab) || (unit?.words?.length ? 'words' : unit?.test?.length ? 'test' : skill === 'listening' && unit?.tracks?.length ? 'audio' : 'method');
  const pagesRef = useRef<HTMLDivElement>(null);
  usePinchZoom(pagesRef, zoom, setZoom);

  useEffect(() => {
    if (!unit) return;
    setPage(unit.pages[0]);
    setTrackId(unit.tracks?.[0]?.id ?? null);
    setZoom(1);
    stopSound(); // another lesson → nothing of the previous one keeps sounding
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
  // «one after another» goes on only with tracks of the same kind: a text read aloud never runs on into a 聴解 task
  const nextTrack = track && unit.tracks ? unit.tracks.slice(unit.tracks.indexOf(track) + 1).find((x) => x.kind === track.kind) : undefined;
  const kindName = (k: string) => t(`kind.${k}` as TKey);
  const pages = unitPages(unit);
  const outside = (p: number) => p < unit.pages[0] || p > unit.pages[1];
  const openPage = (p: number) => {
    if (outside(p)) {
      window.open(pageUrl(b.id, p), '_blank', 'noopener');
      return;
    }
    document.querySelector(`[data-page="${p}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  // «⚑ Ошибка в записи»: where the track was cut from, said for the user
  const trackFixFor = (tr: Track) => {
    const { fix, where } = trackFix(b, tr);
    const hint = where && (where.file
      ? t('af.trackFrom', { file: where.file, s: mmss(where.s), e: mmss(where.e) })
      : t('af.trackInRecording', { s: mmss(where.s), e: mmss(where.e) }));
    return { ...fix, hint: hint || undefined };
  };
  const playTrack = (id: string) => { setTrackId(id); setSheet(true); setParams({ skill, tab: 'audio' }, { replace: true }); };
  const hasTimer = skill === 'reading' || b.category === 'exam';
  // «Проверить тест»: a test made from the answer pages waits for the owner (the admin) before anyone sees it
  const canCheck = !!unit.testDraft && (!!b.mine || user?.role === 'admin');
  const tabs: Tab[] = [...(unit.words?.length ? (['words'] as Tab[]) : []), ...(unit.test?.length ? (['test'] as Tab[]) : []), ...(canCheck ? (['check'] as Tab[]) : []), 'method', ...(unit.tracks?.length ? (['audio'] as Tab[]) : []), 'answers', 'cards', 'notes', ...(hasTimer ? (['timer'] as Tab[]) : [])];
  const openTab = (k: Tab) => {
    setSheet(!(k === tab && sheet));
    setParams({ skill, tab: k }, { replace: true });
  };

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
          {(user || PORTABLE) && (
            <div className="card stat" style={{ padding: '8px 14px' }}>
              <span><Icon n="timer" /> {t('unit.time')}</span>
              <b style={{ fontSize: 18 }}>{clock(timer.sessionSeconds)}</b>
            </div>
          )}
          {st.status === 'done'
            ? <button className="btn" onClick={() => patchUnit(b.id, unit.id, { status: 'doing' })}>{t('unit.markUndone')}</button>
            : <button className="btn primary" onClick={() => patchUnit(b.id, unit.id, { status: 'done' })}><IconText text={t('unit.markDone')} /></button>}
        </div>
      </div>
      {!user && <GuestHint compact />}

      <div className="unit-layout">
        <div className="pages-col">
          <div className="pages-toolbar row">
            <span className="small muted">{t('unit.page', { n: page })}</span>
            <div className="spacer" />
            <ZoomControls zoom={zoom} setZoom={setZoom} onFull={() => setViewer(page)} />
          </div>
          <div className="pages" ref={pagesRef} style={{ ['--zoom' as string]: zoom }} title={t('zoom.hint')}>
            {pages.map((p) => (
              <div key={p} className="page-wrap" data-page={p}>
                <img src={pageUrl(b.id, p)} alt={t('unit.page', { n: p })} loading="lazy" onDoubleClick={() => setViewer(p)}
                  style={{ aspectRatio: `1 / ${b.pageRatio ?? 1.414}` }} />
                <div className="page-foot">
                  <span className="small muted">{p}</span>
                  <button className="btn sm ghost icon" title={t('zoom.full')} aria-label={t('zoom.full')} onClick={() => setViewer(p)}><Icon n="search" /></button>
                  {(tracksByPage.get(p) ?? []).map((tr) => (
                    <button key={tr.id} className={`audio-btn ${track?.id === tr.id && tab === 'audio' ? 'playing' : ''}`} onClick={() => playTrack(tr.id)}>
                      <Icon n="play" /> {tr.id} · <IconText text={trackTitle(tr, kindName)} />
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <aside className={`side-col ${sheet ? 'sheet-open' : ''}`} aria-label={t('unit.tools')}>
          <div className="card side-card">
            <div className="sheet-handle" onClick={() => setSheet((x) => !x)}><span /></div>
            <div className="tabs side-tabs">
              {tabs.map((k) => (
                <button key={k} className={tab === k ? 'active' : ''} onClick={() => openTab(k)}>{t(`unit.tab.${k}` as TKey)}</button>
              ))}
            </div>
            <div className="side-body">
              {tab === 'words' && unit.words?.length ? <WordsPanel book={b} unit={unit} /> : null}
              {tab === 'method' && <MethodSteps book={b} unit={unit} skill={skill} onOpenPage={(p) => { setSheet(false); openPage(p); }} />}
              {/* audio and timer stay mounted on other tabs: the recording keeps playing, the timer keeps counting */}
              <div hidden={tab !== 'audio'}>{unit.tracks?.length && track ? (
                <div className="stack" style={{ gap: 12 }}>
                  {/* tracks grouped by kind: texts, dialogues, 聴解 tasks, exercises… are never mixed in one list */}
                  <select className="select jp" value={track.id} onChange={(e) => { setAutoStart(false); setTrackId(e.target.value); }}>
                    {TRACK_KINDS.concat(unit.tracks.map((x) => x.kind).filter((k) => !TRACK_KINDS.includes(k)))
                      .filter((k, i, all) => all.indexOf(k) === i && unit.tracks!.some((x) => x.kind === k)).map((k) => (
                        <optgroup key={k} label={kindName(k)}>
                          {unit.tracks!.filter((x) => x.kind === k).map((tr) => (
                            <option key={tr.id} value={tr.id}>{tr.id} · {tr.label || kindName(tr.kind)}{tr.synthetic ? ' · AI' : ''}{tr.page ? ` · p.${tr.page}` : ''}{tr.script ? ' · ✎' : ''}</option>
                          ))}
                        </optgroup>
                      ))}
                  </select>
                  <div className="chip" style={{ alignSelf: 'flex-start' }}><IconText text={trackTitle(track, kindName)} /></div>
                  {track.page && <button className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={() => openPage(track.page!)}><Icon n="file" /> {t('unit.page', { n: track.page })}</button>}
                  <AudioPlayer key={track.id} bookId={b.id} track={track} onOpenPage={openPage} exam={b.category === 'exam'} autoStart={autoStart} fix={trackFixFor(track)}
                    onNext={nextTrack ? () => { setAutoStart(true); setTrackId(nextTrack.id); } : undefined} onAddCard={() => addCard({
                    id: `audio-${b.id}-${track.id}`, type: 'audio', front: `🎧 ${b.title} · ${track.id}`,
                    back: track.script ?? '', ref: { book: b.id, unit: unit.id, page: track.page ?? unit.pages[0], track: track.id, file: track.file, skill: 'listening' },
                  })} />
                </div>
              ) : <p className="muted">{t('unit.noAudio')}</p>}</div>
              {tab === 'answers' && <AnswerSheet book={b} unit={unit} onOpenPage={openPage} />}
              {/* a 聴解 question plays where it is: the player (audio tab) stays mounted and starts the track */}
              {tab === 'test' && <TestPanel book={b} unit={unit} onOpenPage={(p) => { setSheet(false); openPage(p); }}
                onPlay={(id) => { setTrackId(id); setAutoStart(true); }} />}
              {tab === 'check' && canCheck && <TestDraftPanel book={b} unit={unit} onOpenPage={(p) => { setSheet(false); openPage(p); }}
                onSaved={() => { setVer((v) => v + 1); setParams({ skill, tab: 'test' }, { replace: true }); }} />}
              {tab === 'cards' && <CardsPanel book={b} unit={unit} skill={skill} page={page} />}
              {tab === 'notes' && <NotesPanel book={b} unit={unit} />}
              {hasTimer && <div hidden={tab !== 'timer'}><ReadingTimer book={b} unit={unit} /></div>}
            </div>
          </div>
        </aside>
      </div>

      {viewer !== null && (
        <ImageViewer src={pageUrl(b.id, viewer)} label={t('unit.page', { n: viewer })} onClose={() => setViewer(null)}
          onPrev={viewer > 1 ? () => setViewer(viewer - 1) : undefined}
          onNext={viewer < (b.pageCount ?? unit.pages[1]) ? () => setViewer(viewer + 1) : undefined} />
      )}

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
