import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { AudioButton, playSound, stopSound } from '@/components/AudioButton';
import { useT } from '@/i18n';
import { exampleSound, fallbackLang, splitHighlight, wordSound } from '@/lib/content';
import { shuffle } from '@/lib/format';
import type { TransLang, Word } from '@/lib/types';
import { useProgress } from '@/store/progress';
import { useSettings } from '@/store/settings';
import { useSwipe } from '@/hooks/useSwipe';
import { useFixedWords } from '@/lib/wordFixes';
import { Icon } from '@/components/Icon';
const WordFixDialog = lazy(() => import('@/components/WordFixDialog'));

function frontSize(text: string) {
  const n = [...text].length;
  return n <= 2 ? 96 : n <= 3 ? 84 : n <= 4 ? 72 : n <= 6 ? 56 : n <= 8 ? 44 : 34;
}

/** Small "RU" mark when the translation is a stand-in from another language (no Uzbek one, etc.). */
export function FallbackMark({ word, field, lang }: { word: Word; field: 'tr' | 'ex'; lang: TransLang }) {
  const t = useT();
  const from = fallbackLang(word, field, lang);
  if (!from) return null;
  return <span className="chip gray fb-mark" title={t('vocab.fallback', { lang: t(`lang.${from as TransLang}`) })}>{from.toUpperCase()}</span>;
}

export function StatusChip({ id }: { id: string }) {
  const t = useT();
  const status = useProgress((s) => s.items[id]?.status ?? 'new');
  const cls = status === 'known' ? 'good' : status === 'learning' ? 'warn' : 'gray';
  return <span className={`chip ${cls}`}>{t(`status.${status}`)}</span>;
}

export function FlashCards({ words: raw, sectionLabel }: { words: Word[]; sectionLabel: (w: Word) => [string, string] }) {
  const words = useFixedWords(raw); // the corrections (for everyone + one's own) and one's pictures
  const [report, setReport] = useState<Word | null>(null); // «⚑ Ошибка в карточке»
  const t = useT();
  const { transLang, autoplay, cardFront } = useSettings();
  const items = useProgress((s) => s.items);
  const setStatus = useProgress((s) => s.setStatus);
  const [onlyUnknown, setOnlyUnknown] = useState(false);
  const [order, setOrder] = useState<string[]>(() => words.map((w) => w.id));
  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);

  const byId = useMemo(() => new Map(words.map((w) => [w.id, w])), [words]);
  // the deck is frozen when the filter changes so cards don't vanish while you mark them
  const deck = useMemo(
    () => order.filter((id) => !onlyUnknown || items[id]?.status !== 'known'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [order, onlyUnknown],
  );
  useEffect(() => { setOrder(words.map((w) => w.id)); setIdx(0); setFlipped(false); }, [words]);

  const word = deck[idx] ? byId.get(deck[idx]) : undefined;
  const done = idx >= deck.length;
  // another card is shown (or the page is left) → the previous word must not keep sounding
  useEffect(() => () => stopSound(), [word?.id]);

  const go = (d: number) => { setFlipped(false); setIdx((i) => Math.max(0, Math.min(deck.length, i + d))); };
  const flip = () => {
    setFlipped((f) => {
      if (!f && autoplay && word) void playSound(wordSound(word));
      return !f;
    });
  };
  const mark = (status: 'known' | 'learning') => { if (word) { setStatus(word.id, status); go(1); } };

  const swipe = useSwipe(() => go(1), () => go(-1));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'SELECT') return;
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); }
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === '1') mark('learning');
      else if (e.key === '2') mark('known');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const toolbar = (
    <div className="row" style={{ justifyContent: 'center', marginBottom: 18 }}>
      <button className="btn sm" onClick={() => { setOrder(shuffle(words.map((w) => w.id))); setIdx(0); setFlipped(false); }}>⤮ {t('cards.shuffle')}</button>
      <label className="row small" style={{ gap: 6, cursor: 'pointer' }}>
        <input type="checkbox" checked={onlyUnknown} onChange={(e) => { setOnlyUnknown(e.target.checked); setIdx(0); setFlipped(false); }} />
        {t('cards.onlyUnknown')}
      </label>
      <span className="chip gray">{t('cards.of', { i: Math.min(idx + 1, deck.length), n: deck.length })}</span>
    </div>
  );

  if (deck.length === 0) return <>{toolbar}<div className="empty">{t('cards.empty')}</div></>;
  if (done || !word)
    return (
      <>
        {toolbar}
        <div className="empty">
          <div style={{ fontSize: 44 }}><Icon n="party" /></div>
          <p>{t('cards.done')}</p>
          <button className="btn primary" onClick={() => { setIdx(0); setFlipped(false); }}>{t('cards.restart')}</button>
        </div>
      </>
    );

  const [before, hit, after] = splitHighlight(word.ex.ja, word.word, word.hl, word.reading, word.ex.kana);
  const [secNum, secTitle] = sectionLabel(word);
  const frontText = cardFront === 'word' ? word.word : word.tr[transLang];

  return (
    <div>
      {report && <Suspense fallback={null}><WordFixDialog word={report} onClose={() => setReport(null)} /></Suspense>}
      {toolbar}
      {/* swipe left = next card, right = previous (finger or mouse, every device); a tap still flips */}
      <div className="flip-wrap swipeable" {...swipe.handlers}
        style={swipe.dx ? { transform: `translateX(${swipe.dx}px) rotate(${swipe.dx / 40}deg)`, transition: 'none' } : undefined}>
        <div className={`flip ${flipped ? 'flipped' : ''}`} onClick={flip} role="button" aria-label={t('cards.flip')}>
          <div className="face front">
            <div className="meta"><span className="num">№ {word.num}</span><span>{word.level}</span></div>
            <div className="card-status"><StatusChip id={word.id} /></div>
            <div className={cardFront === 'word' ? 'word' : ''}
              style={cardFront === 'word' ? { fontSize: frontSize(frontText) } : { fontSize: 26, fontWeight: 650, color: 'var(--accent)' }}>
              {frontText}
            </div>
            <div className="hint">{t('cards.flip')} ↻</div>
          </div>
          <div className="face back">
            <div className="meta"><span className="num">№ {word.num} · {word.level}</span><span className="jp">{word.word}</span></div>
            {word.picture && <img className="card-picture" src={word.picture} alt="" />}
            <div className="reading">{word.reading}</div>
            <div className="meaning">{word.tr[transLang]} <FallbackMark word={word} field="tr" lang={transLang} /></div>
            {word.ex.ja && (
              <div className="ex">{before}<mark>{hit}</mark>{after}</div>
            )}
            {word.ex.ja && <div className="ex-tr">{word.ex[transLang]} <FallbackMark word={word} field="ex" lang={transLang} /></div>}
            <div className="audio-row">
              <AudioButton sound={wordSound(word)} label={t('cards.word')} />
              {word.ex.ja && <AudioButton sound={exampleSound(word)} label={t('vocab.exampleBtn')} />}
            </div>
            <button className="btn sm ghost card-report" onClick={(e) => { e.stopPropagation(); setReport(word); }}><Icon n="flag" /> {t('wf.report')}</button>
            {word.credit && <div className="small muted credit"><Icon n="mic" /> {t('vocab.audioBy', { who: word.credit })}</div>}
            <div className="section-tag"><b>SECTION {secNum}</b>　｜　<span className="jp">{secTitle}</span></div>
          </div>
        </div>
      </div>
      <div className="card-controls">
        <button className="btn icon" onClick={() => go(-1)} disabled={idx === 0} aria-label="prev">←</button>
        {/* on phones the labels are shorter and «flip» is just ↻, so all five buttons stay on one line */}
        <button className="btn warn" onClick={() => mark('learning')} title={t('cards.learning')}>
          <span className="cc-long">{t('cards.learning')}</span><span className="cc-short">{t('cards.learningShort')}</span>
        </button>
        <button className="btn" onClick={flip} title={t('cards.flip')} aria-label={t('cards.flip')}>↻<span className="cc-long"> {t('cards.flip')}</span></button>
        <button className="btn good" onClick={() => mark('known')} title={t('cards.know')}>
          <Icon n="check" /> <span className="cc-long">{t('cards.know')}</span><span className="cc-short">{t('cards.knowShort')}</span>
        </button>
        <button className="btn icon" onClick={() => go(1)} aria-label="next">→</button>
      </div>
      <p className="small muted" style={{ textAlign: 'center', marginTop: 14 }}>{t('cards.hint')} · {t('cards.swipeHint')}</p>
    </div>
  );
}
