import { useEffect, useRef, useState } from 'react';
import { useT, type TKey } from '@/i18n';
import type { Book, Skill, Unit } from '@/lib/books';
import { clock, formatDuration } from '@/lib/format';
import { useStudy, useUnitState, type Card, type CardType } from '@/store/studyState';

/** The method checklist of a lesson: six evidence-based steps for the chosen skill. */
export function MethodSteps({ book, unit, skill }: { book: Book; unit: Unit; skill: Skill }) {
  const t = useT();
  const st = useUnitState(book.id, unit.id);
  const patch = useStudy((s) => s.patchUnit);
  const steps = [1, 2, 3, 4, 5, 6].map((i) => `${skill}.s${i}`);
  const done = steps.filter((k) => st.steps[k]).length;
  return (
    <div className="stack" style={{ gap: 8 }}>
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
              {checked && <span className="small">{row?.ok ? '✓' : `✗ → ${k.a}`}</span>}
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
      <p className="small muted" style={{ margin: 0 }}>{t('answers.hint')}</p>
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
              <button className={`btn sm icon ${row.ok === true ? 'good' : ''}`} onClick={() => setRow(n, row.mine, row.ok === true ? undefined : true)}>✓</button>
              <button className={`btn sm icon ${row.ok === false ? 'danger warn' : ''}`} onClick={() => setRow(n, row.mine, row.ok === false ? undefined : false)}>✗</button>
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
              <button key={p} className={`chip ${hasPoint(p) ? 'good' : 'gray'} jp`} style={{ border: 0, cursor: hasPoint(p) ? 'default' : 'pointer', fontSize: 14 }}
                onClick={() => !hasPoint(p) && addPoint(p)} title={t('cards.save')}>
                {hasPoint(p) ? '✓ ' : '＋ '}{p}
              </button>
            ))}
          </div>
          <p className="small muted" style={{ margin: 0 }}>{t('cards.pointsHint')}</p>
          <hr style={{ border: 0, borderTop: '1px dashed var(--line-strong)', width: '100%', margin: '4px 0' }} />
        </div>
      ) : null}
      <form className="stack" style={{ gap: 8 }} onSubmit={(e) => {
        e.preventDefault();
        addCard({ type, front: front.trim(), back: back.trim(), example: example.trim() || undefined, ref: { book: book.id, unit: unit.id, page, skill } });
        setFront(''); setBack(''); setExample('');
      }}>
        <div className="tabs" style={{ alignSelf: 'flex-start' }}>
          {(['grammar', 'sentence'] as CardType[]).map((k) => (
            <button type="button" key={k} className={type === k ? 'active' : ''} onClick={() => setType(k)}>{t(`cards.type.${k}`)}</button>
          ))}
        </div>
        <input className="input jp" required placeholder={t('cards.front')} value={front} onChange={(e) => setFront(e.target.value)} />
        <textarea className="input" required rows={2} placeholder={t('cards.back')} value={back} onChange={(e) => setBack(e.target.value)} />
        <input className="input jp" placeholder={t('cards.example')} value={example} onChange={(e) => setExample(e.target.value)} />
        <button className="btn primary sm">{t('cards.save')}</button>
        <p className="small muted" style={{ margin: 0 }}>💡 {t('cards.tip')}</p>
      </form>
      <h4 style={{ margin: '6px 0 0' }}>{t('cards.inUnit')} · {cards.length}</h4>
      {cards.length === 0 ? <p className="small muted" style={{ margin: 0 }}>{t('cards.none')}</p> : (
        <div className="stack" style={{ gap: 6 }}>
          {cards.sort((a, b) => b.created - a.created).map((c) => (
            <div key={c.id} className="mini-card">
              <span className="chip gray">{t(`cards.type.${c.type}`)}</span>
              <b className="jp">{c.front}</b>
              <span className="small muted">{c.back}</span>
              <button className="btn sm ghost danger" title={t('review.delete')} onClick={() => remove(`c:${c.id}`)}>✕</button>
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

/** Reading timer: counts towards the lesson total and warns when the goal time is over. */
export function ReadingTimer({ book, unit }: { book: Book; unit: Unit }) {
  const t = useT();
  const st = useUnitState(book.id, unit.id);
  const patch = useStudy((s) => s.patchUnit);
  const [running, setRunning] = useState(false);
  const [sec, setSec] = useState(0);
  const [goal, setGoal] = useState(10);
  const saved = useRef(0);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [running]);
  // store the time in the lesson every 15 s and when stopped
  useEffect(() => {
    if (sec - saved.current >= 15 || (!running && sec > saved.current)) {
      patch(book.id, unit.id, { readSeconds: st.readSeconds + (sec - saved.current) });
      saved.current = sec;
    }
  }, [sec, running]); // eslint-disable-line react-hooks/exhaustive-deps
  const units = { h: t('time.h'), m: t('time.m'), s: t('time.s') };
  const over = sec >= goal * 60;
  return (
    <div className="stack" style={{ gap: 10, alignItems: 'center' }}>
      <div className={`timer-face ${over ? 'over' : ''}`}>{clock(sec)}</div>
      <div className="bar" style={{ width: '100%' }}><span className={over ? 'learning' : 'known'} style={{ width: `${Math.min(100, (sec / (goal * 60)) * 100)}%` }} /></div>
      <div className="row">
        <button className="btn primary" onClick={() => setRunning((r) => !r)}>{running ? t('timer.pause') : t('timer.start')}</button>
        <button className="btn" onClick={() => { setRunning(false); setSec(0); saved.current = 0; }}>{t('timer.reset')}</button>
        <label className="row small">{t('timer.target')}
          <input className="input" type="number" min={1} max={90} value={goal} style={{ width: 64 }} onChange={(e) => setGoal(Math.max(1, Number(e.target.value) || 1))} />
        </label>
      </div>
      {over && <p className="small" style={{ color: 'var(--warn)', margin: 0 }}>{t('timer.over')}</p>}
      <p className="small muted" style={{ margin: 0 }}>{t('timer.total', { t: formatDuration(st.readSeconds, units) })}</p>
    </div>
  );
}
