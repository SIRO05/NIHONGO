import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { AudioButton, playSound, stopSound, type Sound } from '@/components/AudioButton';
import { useT } from '@/i18n';
import { wordSound } from '@/lib/content';
import { shuffle } from '@/lib/format';
import { readJSON, writeJSON } from '@/lib/storage';
import { BOX, kanjiScore, matchStroke, loadStrokes, type KanjiStrokes, type Pt } from '@/lib/strokes';
import type { Word } from '@/lib/types';
import { useSettings } from '@/store/settings';
import { useFixedWords } from '@/lib/wordFixes';
import { recordWriting } from '@/lib/practice';
import { Icon } from '@/components/Icon';

/**
 * Kanji writing practice. A word's meaning + reading (or only its sound) is shown, and every kanji of it is written
 * from memory, stroke by stroke. The way to learn it (graduated hints): a kanji met for the first time is traced over
 * its grey outline with the stroke order shown; after one good writing only the next stroke is hinted when a stroke
 * goes wrong; after two, it is written from memory. Each stroke is checked at once (lib/strokes.ts) and the mark of
 * the kanji is shown in %; the next kanji comes only with 80 % or more — or «I'll repeat it later», which puts the
 * word back at the end of the queue.
 */
type Mode = 'meaning' | 'audio';
const PASS = 80;
const KEY = 'nihongo-writing';
type Stats = Record<string, { p: number; best: number; t: number }>; // p = kanji written with ≥ 80 %
const isKanji = (c: string) => /[一-鿿㐀-䶿々]/.test(c);

export function Writing({ words: raw }: { words: Word[] }) {
  const t = useT();
  const words = useFixedWords(raw);
  const transLang = useSettings((s) => s.transLang);
  const pool = useMemo(() => words.filter((w) => [...w.word].some(isKanji)), [words]);
  const [mode, setMode] = useState<Mode>('meaning');
  const [queue, setQueue] = useState<Word[] | null>(null);
  const [pos, setPos] = useState(0); // word in the queue
  const [ci, setCi] = useState(0); // kanji in the word
  const [results, setResults] = useState<number[]>([]);

  if (!pool.length) return <div className="empty">{t('wr.noKanji')}</div>;
  if (!queue) {
    return (
      <div className="card stack" style={{ gap: 14, maxWidth: 560, margin: '0 auto' }}>
        <h2 style={{ margin: 0 }}><Icon n="write" /> {t('wr.title')}</h2>
        <p className="muted" style={{ margin: 0 }}>{t('wr.intro')}</p>
        <div className="tabs" style={{ alignSelf: "flex-start", flexWrap: "wrap" }}>
          {(['meaning', 'audio'] as Mode[]).map((m) => (
            <button key={m} className={mode === m ? 'active' : ''} onClick={() => setMode(m)}>{t(m === 'meaning' ? 'wr.modeMeaning' : 'wr.modeAudio')}</button>
          ))}
        </div>
        <p className="small muted" style={{ margin: 0 }}>{t('wr.method')}</p>
        <button className="btn primary" onClick={() => { setQueue(shuffle(pool)); setPos(0); setCi(0); setResults([]); }}><Icon n="play" /> {t('wr.start', { n: pool.length })}</button>
      </div>
    );
  }
  if (pos >= queue.length) {
    const avg = results.length ? Math.round(results.reduce((s, x) => s + x, 0) / results.length) : 0;
    return (
      <div className="empty">
        <div style={{ fontSize: 44 }}><Icon n="party" /></div>
        <p>{t('wr.done', { n: results.length, avg })}</p>
        <button className="btn primary" onClick={() => setQueue(null)}>{t('cards.restart')}</button>
      </div>
    );
  }
  const word = queue[pos];
  const chars = [...word.word];
  const kanjiAt = chars.map((c, i) => (isKanji(c) ? i : -1)).filter((i) => i >= 0);
  const target = chars[kanjiAt[ci]];

  const nextKanji = (score: number) => {
    setResults((r) => [...r, score]);
    if (ci + 1 < kanjiAt.length) setCi(ci + 1);
    else { setCi(0); setPos(pos + 1); }
  };
  const later = () => { // the word comes again at the end of the queue
    setQueue([...queue, word]);
    setCi(0);
    setPos(pos + 1);
  };

  return (
    <div className="stack" style={{ gap: 14, alignItems: 'center' }}>
      <div className="row" style={{ justifyContent: 'center' }}>
        <span className="chip gray">{t('cards.of', { i: pos + 1, n: queue.length })}</span>
        <button className="btn sm ghost" onClick={() => setQueue(null)}><Icon n="close" /> {t('wr.stop')}</button>
      </div>
      <Prompt word={word} mode={mode} chars={chars} kanjiAt={kanjiAt} ci={ci} transLang={transLang} example={exampleFor(word, words)} />
      <KanjiPad key={`${word.id}-${pos}-${ci}`} kanji={target} mode={mode} onPass={nextKanji} onLater={later} />
    </div>
  );
}

/** A kanji card (one kanji, its on / kun readings) is not one sound: in «audio → kanji» a word with this kanji is heard
 *  instead — one of the lesson's words (its own recording), or the example the card gives («虫歯（むしば）— …»);
 *  the word is shown with the kanji to write hidden (▢歯). */
interface Example { chars: string[]; at: number; sound: Sound }
function exampleFor(word: Word, pool: Word[]): Example | null {
  const k = [...word.word];
  if (k.length !== 1 || !isKanji(k[0])) return null;
  const other = pool.filter((w) => w.id !== word.id && w.word.length > 1 && w.word.includes(k[0]) && /[ぁ-ゖァ-ヺ]/.test(w.reading));
  const best = other.find((w) => w.audio.word) ?? other[0];
  if (best) return { chars: [...best.word], at: [...best.word].indexOf(k[0]), sound: wordSound(best) };
  for (const txt of Object.values(word.tr)) {
    for (const m of txt.matchAll(/([一-鿿々ぁ-ゖ]{2,8})（([ぁ-ゖァ-ヺー]+)）/g)) {
      if (m[1].includes(k[0])) return { chars: [...m[1]], at: [...m[1]].indexOf(k[0]), sound: { text: m[2], exact: true } };
    }
  }
  return null;
}

function Prompt({ word, mode, chars, kanjiAt, ci, transLang, example }: { word: Word; mode: Mode; chars: string[]; kanjiAt: number[]; ci: number; transLang: string; example: Example | null }) {
  const t = useT();
  const sound = (mode === 'audio' && example?.sound) || wordSound(word);
  useEffect(() => {
    if (mode === 'audio') void playSound(sound);
    return () => stopSound();
  }, [word.id, mode]); // eslint-disable-line react-hooks/exhaustive-deps
  if (mode === 'audio' && example) {
    return (
      <div className="card stack" style={{ gap: 6, alignItems: 'center', minWidth: 'min(100%, 420px)', textAlign: 'center' }}>
        <AudioButton sound={sound} label={t('wr.listenExample')} />
        <div className="jp" style={{ fontSize: 30, letterSpacing: 4 }}>
          {example.chars.map((c, i) => <span key={i} style={i === example.at ? { color: 'var(--accent)' } : undefined}>{i === example.at ? '▢' : c}</span>)}
        </div>
        <div className="small muted">{t('wr.exampleHint')}</div>
      </div>
    );
  }
  return (
    <div className="card stack" style={{ gap: 6, alignItems: 'center', minWidth: 'min(100%, 420px)', textAlign: 'center' }}>
      {mode === 'meaning'
        ? <div style={{ fontSize: 22, fontWeight: 650, color: 'var(--accent)' }}>{word.tr[transLang as 'en']}</div>
        : <AudioButton sound={sound} label={t('wr.listen')} />}
      <div className="jp" style={{ fontSize: 30, letterSpacing: 4 }}>
        {chars.map((c, i) => {
          const k = kanjiAt.indexOf(i);
          if (k < 0) return <span key={i}>{c}</span>; // kana of the word are shown
          if (k < ci) return <span key={i} style={{ color: 'var(--good, #2f9e44)' }}>{c}</span>; // written
          return <span key={i} style={{ color: k === ci ? 'var(--accent)' : 'var(--muted)' }}>{k === ci ? '▢' : '□'}</span>;
        })}
      </div>
      {mode === 'meaning' && <div className="jp muted" style={{ fontSize: 18 }}>{word.reading}</div>}
    </div>
  );
}

function KanjiPad({ kanji, mode, onPass, onLater }: { kanji: string; mode: Mode; onPass: (score: number) => void; onLater: () => void }) {
  const t = useT();
  const [data, setData] = useState<KanjiStrokes | null | undefined>(undefined);
  const stats = readJSON<Stats>(KEY, {});
  const level = Math.min(2, stats[kanji]?.p ?? 0); // 0 trace · 1 hints · 2 from memory
  const [done, setDone] = useState<number[]>([]); // score of every accepted stroke
  const [misses, setMisses] = useState(0);
  const [missHere, setMissHere] = useState(0); // misses on the current stroke
  const [drawing, setDrawing] = useState<Pt[] | null>(null);
  const [wrong, setWrong] = useState<Pt[] | null>(null);
  const [demo, setDemo] = useState(level === 0); // stroke-order animation
  const [msg, setMsg] = useState('');
  const svg = useRef<SVGSVGElement>(null);
  const ink = useRef<Pt[] | null>(null); // the stroke being drawn (a ref: pointer events come faster than renders)

  useEffect(() => { void loadStrokes(kanji).then(setData); }, [kanji]);
  useEffect(() => { if (demo && data) { const id = setTimeout(() => setDemo(false), data.paths.length * 650 + 500); return () => clearTimeout(id); } }, [demo, data]);

  if (data === undefined) return <div className="empty">{t('common.loading')}</div>;
  if (data === null) return <div className="empty">{t('wr.noData', { k: kanji })} <button className="btn sm" onClick={() => onPass(100)}>→</button></div>;

  const n = data.paths.length;
  const finished = done.length === n;
  const score = kanjiScore(done, misses);
  const live = done.length ? kanjiScore(done, misses) : null;
  const passed = finished && score >= PASS;
  const showOutline = level === 0 || demo;
  const showNext = !finished && (level === 0 || (level === 1 && missHere > 0) || missHere >= 3);

  const toBox = (e: PointerEvent): Pt => {
    const r = svg.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * BOX, ((e.clientY - r.top) / r.height) * BOX];
  };
  const down = (e: PointerEvent) => {
    if (finished || demo) return;
    try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* the stroke still works without capture */ }
    setWrong(null);
    ink.current = [toBox(e)];
    setDrawing(ink.current);
  };
  const move = (e: PointerEvent) => {
    if (!ink.current) return;
    ink.current = [...ink.current, toBox(e)];
    setDrawing(ink.current);
  };
  const up = () => {
    const stroke = ink.current;
    ink.current = null;
    setDrawing(null);
    if (!stroke) return;
    if (stroke.length < 2) stroke.push([stroke[0][0] + 0.5, stroke[0][1] + 0.5]); // a tap = a dot
    const r = matchStroke(stroke, data.points, done.length);
    if (r.accepted) {
      const next = [...done, r.score];
      setDone(next);
      setMissHere(0);
      setMsg(r.reversed ? t('wr.reversed') : '');
      if (next.length === n) {
        const final = kanjiScore(next, misses);
        const s = readJSON<Stats>(KEY, {});
        const cur = s[kanji] ?? { p: 0, best: 0, t: 0 };
        s[kanji] = { p: cur.p + (final >= PASS ? 1 : 0), best: Math.max(cur.best, final), t: Date.now() };
        writeJSON(KEY, s);
        recordWriting(mode, kanji, final); // the progress page: by mode, in the account
      }
    } else {
      setWrong(stroke);
      setMisses(misses + 1);
      setMissHere(missHere + 1);
      setMsg(t(r.wrongOrder ? 'wr.wrongOrder' : 'wr.missed', { n: done.length + 1 }));
    }
  };
  const retry = () => { setDone([]); setMisses(0); setMissHere(0); setWrong(null); setMsg(''); };
  const color = (s: number) => (s >= PASS ? 'var(--good, #2f9e44)' : s >= 60 ? 'var(--warn, #f08c00)' : 'var(--bad, #e03131)');
  const line = (p: Pt[]) => p.map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)},${q[1].toFixed(1)}`).join('');

  return (
    <div className="stack" style={{ gap: 10, alignItems: 'center', width: '100%' }}>
      <div className="write-pad">
        <svg ref={svg} viewBox={`0 0 ${BOX} ${BOX}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { ink.current = null; setDrawing(null); }}
          role="img" aria-label={t('wr.padLabel')}>
          <rect x="0" y="0" width={BOX} height={BOX} className="wp-bg" />
          <path d={`M${BOX / 2},0V${BOX}M0,${BOX / 2}H${BOX}`} className="wp-grid" />
          {showOutline && data.paths.map((d, i) => <path key={i} d={d} className="wp-outline" />)}
          {demo && data.paths.map((d, i) => <path key={`a${i}`} d={d} className="wp-demo" pathLength={1} style={{ animationDelay: `${i * 0.65}s` }} />)}
          {!demo && data.paths.slice(0, done.length).map((d, i) => <path key={`d${i}`} d={d} className="wp-done" style={{ stroke: color(done[i] * 100) }} />)}
          {!demo && showNext && <path d={data.paths[done.length]} className="wp-next" />}
          {!demo && showNext && <circle cx={data.points[done.length][0][0]} cy={data.points[done.length][0][1]} r="3" className="wp-start" />}
          {wrong && <path d={line(wrong)} className="wp-wrong" />}
          {drawing && <path d={line(drawing)} className="wp-ink" />}
        </svg>
      </div>
      {/* the mark of the kanji, live while writing */}
      <div className="wr-meter" aria-label={t('wr.score')}>
        <div className="wr-bar"><div style={{ width: `${live ?? 0}%`, background: color(live ?? 0) }} /><span className="wr-pass" style={{ left: `${PASS}%` }} /></div>
        <b style={{ color: live == null ? 'var(--muted)' : color(live) }}>{live == null ? '—' : `${live}%`}</b>
        <span className="small muted">{t('wr.strokes', { a: done.length, b: n })}</span>
      </div>
      <div className="small muted" style={{ minHeight: 18, textAlign: 'center' }}>
        {msg || (finished ? (passed ? t('wr.passed', { s: score }) : t('wr.failed', { s: score, p: PASS })) : t(['wr.level0', 'wr.level1', 'wr.level2'][level] as 'wr.level0'))}
      </div>
      <div className="row" style={{ justifyContent: 'center' }}>
        <button className="btn sm" onClick={() => { retry(); setDemo(true); }} disabled={demo}><Icon n="play" /> {t('wr.order')}</button>
        {!passed && <button className="btn sm" onClick={retry} disabled={!done.length && !misses}>↺ {t('wr.again')}</button>}
        {!passed && <button className="btn sm warn" onClick={onLater}><Icon n="next" /> {t('wr.later')}</button>}
        {passed && <button className="btn primary" onClick={() => onPass(score)}>{t('wr.next')} →</button>}
      </div>
    </div>
  );
}
