import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { GuestHint } from '@/components/GuestHint';
import { ImageViewer } from '@/components/Zoom';
import { AudioButton, stopSound, textSound } from '@/components/AudioButton';
import { useActivity } from '@/hooks/studyTimer';
import { useT, type TKey } from '@/i18n';
import { bookAsset, pageUrl, SKILLS, type Skill } from '@/lib/books';
import { formatInterval, previewIntervals, type Grade } from '@/lib/fsrs';
import { dueCards, useStudy, type Card } from '@/store/studyState';
import { Icon, IconText } from '@/components/Icon';

/** Spaced-repetition session over all cards (grammar, sentences, mistakes, audio) — interleaved across books. */
export function ReviewPage() {
  const t = useT();
  const items = useStudy((s) => s.items);
  const grade = useStudy((s) => s.gradeCard);
  const remove = useStudy((s) => s.remove);
  const [filter, setFilter] = useState<Skill | 'all'>('all');
  const [shown, setShown] = useState(false);
  const [viewer, setViewer] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  useActivity('grammar', 'review');
  useEffect(() => { const id = setInterval(() => setTick((x) => x + 1), 30_000); return () => clearInterval(id); }, []);

  const cards = useMemo(() => Object.values(items).map((v) => v.value as Card | null)
    .filter((c): c is Card => !!c && typeof c === 'object' && 'sched' in c)
    .filter((c) => filter === 'all' || (c.ref.skill ?? (c.type === 'audio' ? 'listening' : 'grammar')) === filter), [items, filter]);
  const due = useMemo(() => dueCards(cards), [cards, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const card = due[0];
  const iu = { m: t('interval.m'), h: t('interval.h'), d: t('interval.d'), mo: t('interval.mo') };
  const counts = { a: cards.filter((c) => c.sched.state === 'new').length, l: cards.filter((c) => c.sched.state === 'learning' || c.sched.state === 'relearning').length, r: cards.filter((c) => c.sched.state === 'review').length };
  const nextDue = cards.length && !card ? Math.min(...cards.map((c) => c.sched.due)) - Date.now() : null;

  useEffect(() => { setShown(false); return () => stopSound(); }, [card?.id]); // next card → the old one stops sounding
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!card || (e.target as HTMLElement).tagName === 'INPUT') return;
      if (!shown && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); setShown(true); }
      else if (shown && ['1', '2', '3', '4'].includes(e.key)) grade(card.id, Number(e.key) as Grade);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const preview = card ? previewIntervals(card.sched) : null;
  return (
    <div className="stack" style={{ gap: 20, maxWidth: 820, margin: '0 auto', width: '100%' }}>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div>
          <h1>{t('review.title')}</h1>
          <p className="muted small" style={{ margin: '6px 0 0' }}>{t('review.stats', { n: cards.length, ...counts })}</p>
        </div>
        <div className="spacer" />
        <div className="tabs">
          {(['all', ...SKILLS] as const).map((s) => <button key={s} className={filter === s ? 'active' : ''} onClick={() => setFilter(s)}>{s === 'all' ? t('common.all') : t(`nav.${s}` as TKey)}</button>)}
        </div>
      </div>
      <GuestHint compact />
      {cards.length === 0 ? <div className="card empty">{t('review.empty')}</div>
        : !card ? (
          <div className="card empty">
            <div style={{ fontSize: 40 }}><Icon n="party" /></div>
            <p>{t('review.none')}</p>
            {nextDue !== null && <p className="small">{t('review.next', { t: formatInterval(Math.max(60_000, nextDue), iu) })}</p>}
          </div>
        ) : (
          <>
            <div className="chip" style={{ alignSelf: 'flex-start' }}>{t('review.due', { n: due.length })}</div>
            <div className="card review-card">
              <div className="row small muted">
                <span className="chip gray">{t(`cards.type.${card.type}`)}</span>
                <span className="jp">{card.ref.book}</span>
                <div className="spacer" />
                <Link to={`/book/${card.ref.book}/${card.ref.unit}${card.ref.skill ? `?skill=${card.ref.skill}` : ''}`}>{t('review.open')} →</Link>
              </div>
              <div className="review-front jp"><IconText text={card.front} /></div>
              {card.type !== 'audio' && textSound(card.front, card.reading) && (
                <div className="row" style={{ justifyContent: 'center' }}><AudioButton sound={textSound(card.front, card.reading)!} label="" /></div>
              )}
              {card.type === 'audio' && card.ref.track && (
                <audio controls src={bookAsset(card.ref.book, card.ref.file ?? `a/${card.ref.track}.mp3`)} style={{ width: '100%' }} />
              )}
              {shown ? (
                <div className="stack" style={{ gap: 10 }}>
                  <hr />
                  {card.back && <div className="review-back jp">{card.back}</div>}
                  {card.example && <div className="row jp muted" style={{ justifyContent: 'center' }}><Icon n="pencil" /> {card.example}
                    {textSound(card.example) && <AudioButton sound={textSound(card.example)!} label="" />}</div>}
                  {(card.type === 'mistake' || card.type === 'grammar') && card.ref.page && (
                    <button className="review-page-btn" onClick={() => setViewer(card.ref.page!)} title={t('zoom.full')}>
                      <img className="review-page" src={pageUrl(card.ref.book, card.ref.page)} alt="" />
                    </button>
                  )}
                  {viewer !== null && <ImageViewer src={pageUrl(card.ref.book, viewer)} label={t('unit.page', { n: viewer })} onClose={() => setViewer(null)}
                    onPrev={() => setViewer(Math.max(1, viewer - 1))} onNext={() => setViewer(viewer + 1)} />}
                  <div className="grade-row">
                    {([1, 2, 3, 4] as Grade[]).map((g) => (
                      <button key={g} className={`btn grade g${g}`} onClick={() => grade(card.id, g)}>
                        <b>{t((['review.again', 'review.hard', 'review.good', 'review.easy'] as TKey[])[g - 1])}</b>
                        <span className="small">{formatInterval(preview![g], iu)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <button className="btn primary" style={{ alignSelf: 'center' }} onClick={() => setShown(true)}>{t('review.show')}</button>
              )}
              <div className="row"><div className="spacer" /><button className="btn sm ghost danger" onClick={() => remove(`c:${card.id}`)}>{t('review.delete')}</button></div>
            </div>
            <p className="small muted" style={{ textAlign: 'center', margin: 0 }}>Space — {t('review.show')} · 1–4</p>
          </>
        )}
    </div>
  );
}

export function MethodPage() {
  const t = useT();
  useActivity('other');
  return (
    <div className="stack" style={{ gap: 20, maxWidth: 860 }}>
      <h1>{t('method.title')}</h1>
      <p>{t('method.intro')}</p>
      <div className="stack" style={{ gap: 10 }}>
        {[1, 2, 3, 4, 5, 6, 7].map((i) => (
          <div key={i} className="card row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
            <span className="step-n big">{i}</span>
            <span>{t(`method.p${i}` as TKey)}</span>
          </div>
        ))}
      </div>
      {SKILLS.map((s) => (
        <section key={s} className="card stack" style={{ gap: 8 }}>
          <h2>{t(`skill.${s}` as TKey)}</h2>
          <ol style={{ margin: 0, paddingLeft: 20 }}>
            {[1, 2, 3, 4, 5, 6].map((i) => <li key={i}>{t(`method.${s}.s${i}` as TKey)}</li>)}
          </ol>
          <Link className="btn sm" style={{ alignSelf: 'flex-start' }} to={`/study/${s}`}>{t('module.open')} →</Link>
        </section>
      ))}
    </div>
  );
}
