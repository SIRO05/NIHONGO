import { useEffect, useRef, useState } from 'react';
import { useT, type TKey } from '@/i18n';
import type { Book, Skill, Unit } from '@/lib/books';
import { clock, formatDuration } from '@/lib/format';
import { AudioButton, textSound } from '@/components/AudioButton';
import { useSettings } from '@/store/settings';
import { useStudy, useUnitState, type Card, type CardType, type TimerRun } from '@/store/studyState';
import { Icon, IconText } from '@/components/Icon';

/** What the book's authors recommend (found in the preface by the importer, or summarised by AI). */
function BookGuideBox({ book, onOpenPage }: { book: Book; onOpenPage?: (p: number) => void }) {
  const t = useT();
  const g = book.guide;
  const items = (g?.steps?.length ? g.steps : g?.tips ?? []).filter((x) => x.trim());
  if (!g || (!items.length && !g.summary && !g.pages)) return null;
  return (
    <details className="guide-box" open>
      <summary><b><Icon n="book" /> {t('guide.title')}</b></summary>
      {g.summary && <p className="small" style={{ margin: '6px 0' }}>{g.summary}</p>}
      {items.length > 0 && <ul className="small jp" style={{ margin: '6px 0', paddingLeft: 18 }}>{items.map((x, i) => <li key={i}>{x}</li>)}</ul>}
      {g.schedule && <p className="small muted" style={{ margin: '4px 0' }}><Icon n="calendar" /> {t('guide.schedule')}: {g.schedule}</p>}
      {g.pages && onOpenPage && <button className="btn sm ghost" onClick={() => onOpenPage(g.pages![0])}><Icon n="file" /> {t('guide.pages', { a: g.pages[0], b: g.pages[1] })}</button>}
    </details>
  );
}

/** The method checklist of a lesson: six evidence-based steps for the chosen skill (+ the authors' own advice). */
export function MethodSteps({ book, unit, skill, onOpenPage }: { book: Book; unit: Unit; skill: Skill; onOpenPage?: (p: number) => void }) {
  const t = useT();
  const st = useUnitState(book.id, unit.id);
  const patch = useStudy((s) => s.patchUnit);
  const steps = [1, 2, 3, 4, 5, 6].map((i) => `${skill}.s${i}`);
  const done = steps.filter((k) => st.steps[k]).length;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <BookGuideBox book={book} onOpenPage={onOpenPage} />
      <div className="bar"><span className="known" style={{ width: `${(done / steps.length) * 100}%` }} /></div>
      {steps.map((k, i) => (
        <label key={k} className={`step ${st.steps[k] ? 'done' : ''}`}>
          <input type="checkbox" checked={!!st.steps[k]}
            onChange={(e) => patch(book.id, unit.id, { steps: { ...st.steps, [k]: e.target.checked } })} />
          <span className="step-n">{i + 1}</span>
          <span>{t(`method.${k}` as TKey)}</span>
        </label>
      ))}
    </div>
  );
}

/** Answer sheet with the official key: choose 1–4 for every question, then check all at once (exam-like). */
function KeyedAnswerSheet({ book, unit, onOpenPage }: { book: Book; unit: Unit; onOpenPage: (p: number) => void }) {
  const t = useT();
  const st = useUnitState(book.id, unit.id);
  const patch = useStudy((s) => s.patchUnit);
  const addCard = useStudy((s) => s.addCard);
  const items = useStudy((s) => s.items);
  const key = unit.answerKey!;
  const checked = key.every((k) => st.answers[k.q]?.ok !== undefined);
  const right = key.filter((k) => st.answers[k.q]?.ok).length;
  const answered = key.filter((k) => st.answers[k.q]?.mine).length;

  const choose = (q: string, mine: string) => { if (!checked) patch(book.id, unit.id, { answers: { ...st.answers, [q]: { mine } } }); };
  const check = () => {
    const answers = { ...st.answers };
    for (const k of key) {
      const mine = answers[k.q]?.mine ?? '';
      const ok = mine === k.a;
      answers[k.q] = { mine, ok };
      const cardId = `mistake-${book.id}-${unit.id}-${k.q}`;
      if (!ok && !items[`c:${cardId}`]?.value) {
        addCard({
          id: cardId, type: 'mistake', front: t('answers.mistakeFront', { unit: `${book.title} ${unit.label}`, n: k.q }),
          back: t('answers.keyBack', { a: k.a, mine: mine || '—' }), ref: { book: book.id, unit: unit.id, page: unit.pages[0] },
        });
      }
    }
    patch(book.id, unit.id, { answers });
  };
  return (
    <div className="stack" style={{ gap: 10 }}>
      <p className="small muted" style={{ margin: 0 }}>{t('answers.keyHint')}</p>
      {checked && <span className={`chip ${right / key.length >= 0.8 ? 'good' : right / key.length >= 0.6 ? 'warn' : 'bad'}`} style={{ alignSelf: 'flex-start', fontSize: 15 }}>{t('answers.score', { c: right, t: key.length })} · {Math.round((right / key.length) * 100)}%</span>}
      <div className="answers">
        {key.map((k) => {
          const row = st.answers[k.q];
          return (
            <div key={k.q} className={`key-row ${checked ? (row?.ok ? 'ok' : 'bad') : ''}`}>
              <span className="small muted key-q">{k.q}</span>
              <div className="key-opts">
                {['1', '2', '3', '4'].map((o) => (
                  <button key={o} disabled={checked} onClick={() => choose(k.q, o)}
                    className={`opt ${row?.mine === o ? 'picked' : ''} ${checked && o === k.a ? 'correct' : ''}`}>{o}</button>
                ))}
              </div>
              {checked && <span className="small">{row?.ok ? <Icon n="check" /> : <><Icon n="close" /> → {k.a}</>}</span>}
            </div>
          );
        })}
      </div>
      <div className="row">
        {!checked
          ? <button className="btn primary sm" onClick={check}>{t('answers.check', { n: answered, t: key.length })}</button>
          : <button className="btn sm" onClick={() => patch(book.id, unit.id, { answers: {} })}>{t('answers.retry')}</button>}
        <div className="spacer" />
        {unit.answerPages && <button className="btn sm ghost" onClick={() => onOpenPage(unit.answerPages![0])}>{t('answers.openKey', { a: unit.answerPages[0], b: unit.answerPages[1] })}</button>}
      </div>
    </div>
  );
}

/** Self-check answer sheet: answer first, then compare with the key and mark ✓/✗. Mistakes become review cards. */
export function AnswerSheet({ book, unit, onOpenPage }: { book: Book; unit: Unit; onOpenPage: (p: number) => void }) {
  if (unit.answerKey?.length) return <KeyedAnswerSheet book={book} unit={unit} onOpenPage={onOpenPage} />;
  return <SelfCheckSheet book={book} unit={unit} onOpenPage={onOpenPage} />;
}

function SelfCheckSheet({ book, unit, onOpenPage }: { book: Book; unit: Unit; onOpenPage: (p: number) => void }) {
  const t = useT();
  const st = useUnitState(book.id, unit.id);
  const patch = useStudy((s) => s.patchUnit);
  const addCard = useStudy((s) => s.addCard);
  const items = useStudy((s) => s.items);
  const stored = Object.keys(st.answers).length;
  const [count, setCount] = useState(Math.max(stored, 5));
  const key = unit.answerPages ?? book.answerPages;

  const setRow = (n: number, mine: string, ok?: boolean) => {
    const answers = { ...st.answers, [n]: { mine, ok } };
    patch(book.id, unit.id, { answers });
    const cardId = `mistake-${book.id}-${unit.id}-${n}`;
    if (ok === false && !items[`c:${cardId}`]?.value) {
      addCard({
        id: cardId, type: 'mistake',
        front: t('answers.mistakeFront', { unit: `${book.title} ${unit.label}`, n }),
        back: t('answers.mistakeBack', { mine: mine || '—' }),
        ref: { book: book.id, unit: unit.id, page: unit.pages[0] },
      });
    }
  };
  const marked = Object.values(st.answers).filter((a) => a.ok !== undefined);
  const right = marked.filter((a) => a.ok).length;

  return (
    <div className="stack" style={{ gap: 10 }}>
      <p className="small muted" style={{ margin: 0 }}><IconText text={t('answers.hint')} /></p>
      <div className="row">
        <label className="row small">{t('answers.count')}
          <input className="input" type="number" min={1} max={60} value={count} style={{ width: 72 }}
            onChange={(e) => setCount(Math.max(1, Math.min(60, Number(e.target.value) || 1)))} />
        </label>
        <div className="spacer" />
        {marked.length > 0 && <span className={`chip ${right / marked.length >= 0.8 ? 'good' : right / marked.length >= 0.5 ? 'warn' : 'bad'}`}>{t('answers.score', { c: right, t: marked.length })}</span>}
      </div>
      <div className="answers">
        {Array.from({ length: count }, (_, i) => i + 1).map((n) => {
          const row = st.answers[n] ?? { mine: '' };
          return (
            <div key={n} className="answer-row">
              <span className="muted small">{n}</span>
              <input className="input jp" value={row.mine} placeholder={t('answers.mine')}
                onChange={(e) => setRow(n, e.target.value, row.ok)} />
              <button className={`btn sm icon ${row.ok === true ? 'good' : ''}`} onClick={() => setRow(n, row.mine, row.ok === true ? undefined : true)}><Icon n="check" /></button>
              <button className={`btn sm icon ${row.ok === false ? 'danger warn' : ''}`} onClick={() => setRow(n, row.mine, row.ok === false ? undefined : false)}><Icon n="close" /></button>
            </div>
          );
        })}
      </div>
      <div className="row">
        {key ? <button className="btn sm" onClick={() => onOpenPage(key[0])}>{t('answers.openKey', { a: key[0], b: key[1] })}</button>
          : <span className="small muted">{t('answers.noKey')}</span>}
        <div className="spacer" />
        {stored > 0 && <button className="btn sm ghost danger" onClick={() => patch(book.id, unit.id, { answers: {} })}>{t('answers.reset')}</button>}
      </div>
    </div>
  );
}

/** Create review cards for this lesson; lists the cards that already exist. */
export function CardsPanel({ book, unit, skill, page }: { book: Book; unit: Unit; skill: Skill; page: number }) {
  const t = useT();
  const addCard = useStudy((s) => s.addCard);
  const items = useStudy((s) => s.items);
  const remove = useStudy((s) => s.remove);
  const [type, setType] = useState<CardType>(skill === 'listening' ? 'sentence' : 'grammar');
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [example, setExample] = useState('');
  const [reading, setReading] = useState('');
  const cards = Object.values(items).map((v) => v.value as Card | null)
    .filter((c): c is Card => !!c && typeof c === 'object' && 'sched' in c && c.ref?.book === book.id && c.ref?.unit === unit.id);
  const pointId = (p: string) => `point-${book.id}-${unit.id}-${p}`.slice(0, 110);
  const hasPoint = (p: string) => !!items[`c:${pointId(p)}`]?.value;
  const addPoint = (p: string) => addCard({
    id: pointId(p), type: 'grammar', front: p, back: t('cards.pointBack', { book: book.title, unit: `${unit.label} ${unit.title}` }),
    ref: { book: book.id, unit: unit.id, page: unit.pages[0], skill: 'grammar' },
  });
  const missing = (unit.points ?? []).filter((p) => !hasPoint(p));

  return (
    <div className="stack" style={{ gap: 10 }}>
      {unit.points?.length ? (
        <div className="stack" style={{ gap: 8 }}>
          <div className="row"><h4 style={{ margin: 0 }}>{t('cards.points')}</h4><div className="spacer" />
            {missing.length > 0 && <button className="btn sm" onClick={() => missing.forEach(addPoint)}>{t('cards.addAll', { n: missing.length })}</button>}</div>
          <div className="row" style={{ gap: 6 }}>
            {unit.points.map((p) => (
              <span key={p} className="row" style={{ gap: 2, flexWrap: 'nowrap' }}>
              <button className={`chip ${hasPoint(p) ? 'good' : 'gray'} jp`} style={{ border: 0, cursor: hasPoint(p) ? 'default' : 'pointer', fontSize: 14 }}
                onClick={() => !hasPoint(p) && addPoint(p)} title={t('cards.save')}>
                {hasPoint(p) ? <><Icon n="check" /> </> : '＋ '}{p}
              </button>
              {textSound(p) && <AudioButton sound={textSound(p)!} label="" />}
              </span>
            ))}
          </div>
          <p className="small muted" style={{ margin: 0 }}>{t('cards.pointsHint')}</p>
          <hr style={{ border: 0, borderTop: '1px dashed var(--line-strong)', width: '100%', margin: '4px 0' }} />
        </div>
      ) : null}
      <form className="stack" style={{ gap: 8 }} onSubmit={(e) => {
        e.preventDefault();
        addCard({ type, front: front.trim(), back: back.trim(), example: example.trim() || undefined, reading: reading.trim() || undefined, ref: { book: book.id, unit: unit.id, page, skill } });
        setFront(''); setBack(''); setExample(''); setReading('');
      }}>
        <div className="tabs" style={{ alignSelf: 'flex-start' }}>
          {(['grammar', 'sentence'] as CardType[]).map((k) => (
            <button type="button" key={k} className={type === k ? 'active' : ''} onClick={() => setType(k)}>{t(`cards.type.${k}`)}</button>
          ))}
        </div>
        <input className="input jp" required placeholder={t('cards.front')} value={front} onChange={(e) => setFront(e.target.value)} />
        <input className="input jp" placeholder={`${t('cards.reading')} — ${t('cards.readingHint')}`} title={t('cards.readingHint')} value={reading} onChange={(e) => setReading(e.target.value)} />
        <textarea className="input" required rows={2} placeholder={t('cards.back')} value={back} onChange={(e) => setBack(e.target.value)} />
        <input className="input jp" placeholder={t('cards.example')} value={example} onChange={(e) => setExample(e.target.value)} />
        <button className="btn primary sm">{t('cards.save')}</button>
        <p className="small muted" style={{ margin: 0 }}><Icon n="idea" /> {t('cards.tip')}</p>
      </form>
      <h4 style={{ margin: '6px 0 0' }}>{t('cards.inUnit')} · {cards.length}</h4>
      {cards.length === 0 ? <p className="small muted" style={{ margin: 0 }}>{t('cards.none')}</p> : (
        <div className="stack" style={{ gap: 6 }}>
          {cards.sort((a, b) => b.created - a.created).map((c) => (
            <div key={c.id} className="mini-card">
              <span className="chip gray">{t(`cards.type.${c.type}`)}</span>
              <b className="jp"><IconText text={c.front} /> {c.type !== 'audio' && textSound(c.front, c.reading) && <AudioButton sound={textSound(c.front, c.reading)!} label="" />}</b>
              <span className="small muted">{c.back}</span>
              <button className="btn sm ghost danger" title={t('review.delete')} onClick={() => remove(`c:${c.id}`)}><Icon n="close" /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function NotesPanel({ book, unit }: { book: Book; unit: Unit }) {
  const t = useT();
  const st = useUnitState(book.id, unit.id);
  const patch = useStudy((s) => s.patchUnit);
  const [text, setText] = useState(st.notes);
  useEffect(() => setText(st.notes), [book.id, unit.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (text === st.notes) return;
    const id = setTimeout(() => patch(book.id, unit.id, { notes: text }), 600);
    return () => clearTimeout(id);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  return <textarea className="input" rows={12} value={text} placeholder={t('notes.placeholder')} onChange={(e) => setText(e.target.value)} />;
}

/** Beeps made with Web Audio (no sound files). `at` is seconds from now — the audio clock is not slowed down in
 * background tabs, so the goal alarm is scheduled in advance and rings on time even if the tab is hidden. */
function beep(ctx: AudioContext, kind: 'goal' | 'remind', at = 0): OscillatorNode[] {
  const notes = kind === 'goal' ? [880, 660, 880, 660, 1046, 1318] : [988, 784];
  return notes.map((f, i) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    const t0 = ctx.currentTime + Math.max(0, at) + i * 0.26;
    o.type = 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.5, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.24);
    o.connect(g).connect(ctx.destination);
    o.start(t0); o.stop(t0 + 0.26);
    return o;
  });
}

/**
 * Lesson timer (e.g. timed 読解 like in the exam): the learner sets a goal; at the goal it rings and vibrates, then keeps
 * counting and shows how far over the goal they are. "Finish" stores the attempt (goal vs. spent) in the lesson.
 */
export function ReadingTimer({ book, unit }: { book: Book; unit: Unit }) {
  const t = useT();
  const st = useUnitState(book.id, unit.id);
  const patch = useStudy((s) => s.patchUnit);
  const { timerSound, timerRepeat, set } = useSettings();
  const [goal, setGoal] = useState(st.timerGoal ?? 10);
  const [base, setBase] = useState(0); // seconds counted before the current run
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [result, setResult] = useState<TimerRun | null>(null);
  const ctx = useRef<AudioContext | null>(null);
  const scheduled = useRef<OscillatorNode[]>([]);
  const rang = useRef({ goal: false, minute: 0 });
  const saved = useRef(0);
  const running = startedAt !== null;
  const sec = Math.floor(base + (running ? (now - startedAt) / 1000 : 0));
  const goalSec = goal * 60;
  const over = sec >= goalSec;
  const fmt = (x: number) => clock(Math.abs(x));

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [running]);
  const cancelScheduled = () => { scheduled.current.forEach((o) => { try { o.stop(); } catch { /* already played */ } }); scheduled.current = []; };
  useEffect(() => () => { cancelScheduled(); void ctx.current?.close(); }, []);

  // goal reached: ring (if not already scheduled), vibrate; then optional reminders every minute
  useEffect(() => {
    if (!running) return;
    if (over && !rang.current.goal) {
      rang.current.goal = true;
      if (timerSound && ctx.current && !scheduled.current.length) beep(ctx.current, 'goal');
      scheduled.current = [];
      navigator.vibrate?.([300, 150, 300, 150, 300]);
    }
    const m = over ? Math.floor((sec - goalSec) / 60) : 0;
    if (over && m > rang.current.minute) {
      rang.current.minute = m;
      if (timerRepeat && timerSound && ctx.current) beep(ctx.current, 'remind');
      if (timerRepeat) navigator.vibrate?.(200);
    }
  }, [sec, over, running]); // eslint-disable-line react-hooks/exhaustive-deps
  // the tab title shows the overtime, so it is visible from other tabs too
  useEffect(() => {
    if (!running || !over) return;
    const old = document.title;
    document.title = `⏰ +${fmt(sec - goalSec)} · ${old.replace(/^⏰ \S+ · /, '')}`;
    return () => { document.title = old.replace(/^⏰ \S+ · /, ''); };
  }, [running, over, sec]); // eslint-disable-line react-hooks/exhaustive-deps
  // store the time in the lesson every 15 s and when paused
  useEffect(() => {
    if (sec - saved.current >= 15 || (!running && sec > saved.current)) {
      patch(book.id, unit.id, { readSeconds: st.readSeconds + (sec - saved.current) });
      saved.current = sec;
    }
  }, [sec, running]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = () => {
    setResult(null);
    if (!ctx.current) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx.current = AC ? new AC() : null;
    }
    void ctx.current?.resume();
    cancelScheduled();
    if (timerSound && ctx.current && sec < goalSec) scheduled.current = beep(ctx.current, 'goal', goalSec - sec);
    rang.current.goal = sec >= goalSec;
    setNow(Date.now()); setStartedAt(Date.now());
  };
  const pause = () => { cancelScheduled(); setBase(sec); setStartedAt(null); };
  const reset = () => { cancelScheduled(); setStartedAt(null); setBase(0); saved.current = 0; rang.current = { goal: false, minute: 0 }; };
  const finish = () => {
    if (!sec) return;
    const run: TimerRun = { goal: goalSec, spent: sec, at: new Date().toISOString() };
    patch(book.id, unit.id, { readSeconds: st.readSeconds + (sec - saved.current), timerGoal: goal, timerLog: [run, ...(st.timerLog ?? [])].slice(0, 10) });
    reset(); setResult(run);
  };
  const units = { h: t('time.h'), m: t('time.m'), s: t('time.s') };
  const pct = Math.round((sec / goalSec) * 100);

  return (
    <div className="stack" style={{ gap: 10, alignItems: 'center' }}>
      {over && <div className="timer-alert" role="alert"><IconText text={t('timer.goalReached')} /> <b>{t('timer.overBy', { t: fmt(sec - goalSec) })}</b></div>}
      <div className={`timer-face ${over ? 'over' : ''}`}>{over ? `+${fmt(sec - goalSec)}` : clock(sec)}</div>
      <div className="small muted">
        {over ? t('timer.spent', { spent: fmt(sec), goal: fmt(goalSec), p: pct }) : t('timer.left', { t: fmt(goalSec - sec) })}
      </div>
      <div className="bar" style={{ width: '100%' }}>
        <span className="known" style={{ width: `${Math.min(100, (sec / goalSec) * 100)}%` }} />
        {over && <span className="over-fill" style={{ width: `${Math.min(100, ((sec - goalSec) / goalSec) * 100)}%` }} />}
      </div>
      <div className="row" style={{ justifyContent: 'center' }}>
        <button className="btn primary" onClick={running ? pause : start}><IconText text={running ? t('timer.pause') : t('timer.start')} /></button>
        <button className="btn good" disabled={!sec} onClick={finish}><IconText text={t('timer.finish')} /></button>
        <button className="btn" disabled={!sec} onClick={reset}>{t('timer.reset')}</button>
      </div>
      <div className="row small" style={{ justifyContent: 'center' }}>
        <label className="row" style={{ gap: 6 }}>{t('timer.target')}
          <input className="input" type="number" min={1} max={180} value={goal} style={{ width: 70 }} disabled={running}
            onChange={(e) => { const g = Math.max(1, Math.min(180, Number(e.target.value) || 1)); setGoal(g); rang.current.goal = sec >= g * 60; }} />
        </label>
        <label className="row" style={{ gap: 4 }}><input type="checkbox" checked={timerSound} onChange={(e) => set({ timerSound: e.target.checked })} /> <Icon n="bell" /> {t('timer.sound')}</label>
        <label className="row" style={{ gap: 4 }}><input type="checkbox" checked={timerRepeat} onChange={(e) => set({ timerRepeat: e.target.checked })} /> {t('timer.repeat')}</label>
      </div>
      {result && (
        <div className={`timer-result ${result.spent > result.goal ? 'over' : 'ok'}`}>
          <b>{t('timer.result', { spent: fmt(result.spent), goal: fmt(result.goal) })}</b>
          <span>{result.spent > result.goal ? t('timer.resultOver', { t: fmt(result.spent - result.goal) }) : t('timer.resultUnder', { t: fmt(result.goal - result.spent) })}</span>
        </div>
      )}
      {over && <p className="small" style={{ color: 'var(--warn)', margin: 0, textAlign: 'center' }}>{t('timer.over')}</p>}
      {(st.timerLog?.length ?? 0) > 0 && (
        <div className="stack" style={{ gap: 4, width: '100%' }}>
          <b className="small">{t('timer.history')}</b>
          {st.timerLog!.slice(0, 5).map((r) => (
            <div key={r.at} className="row small" style={{ justifyContent: 'space-between' }}>
              <span className="muted">{new Date(r.at).toLocaleDateString()}</span>
              <span>{fmt(r.spent)} / {fmt(r.goal)}</span>
              <span className={`chip ${r.spent > r.goal ? 'warn' : 'good'}`}>{r.spent > r.goal ? `+${fmt(r.spent - r.goal)}` : `−${fmt(r.goal - r.spent)}`}</span>
            </div>
          ))}
        </div>
      )}
      <p className="small muted" style={{ margin: 0 }}>{t('timer.total', { t: formatDuration(st.readSeconds, units) })}</p>
    </div>
  );
}
