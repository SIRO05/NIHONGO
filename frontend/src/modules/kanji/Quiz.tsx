import { useEffect, useMemo, useRef, useState } from 'react';
import { AudioButton, playSound, stopSound } from '@/components/AudioButton';
import { useT } from '@/i18n';
import { api } from '@/lib/api';
import { wordSound } from '@/lib/content';
import { shuffle } from '@/lib/format';
import type { Word } from '@/lib/types';
import { useAuth } from '@/store/auth';
import { useProgress } from '@/store/progress';
import { useSettings } from '@/store/settings';
import { useFixedWords } from '@/lib/wordFixes';
import { recordQuiz } from '@/lib/practice';
import { Icon } from '@/components/Icon';

type Mode = 'meaning' | 'reverse' | 'reading' | 'listening';
interface Question { word: Word; options: Word[] }

const optionKey = (mode: Mode, w: Word, lang: string) =>
  mode === 'meaning' ? w.tr[lang as 'en'] : mode === 'reading' ? w.reading : w.word;

function buildQuestions(pool: Word[], distractors: Word[], n: number, mode: Mode, lang: string): Question[] {
  return shuffle(pool).slice(0, n).map((word) => {
    const seen = new Set([optionKey(mode, word, lang)]);
    const opts = [word];
    for (const d of shuffle(distractors)) {
      const k = optionKey(mode, d, lang);
      if (!seen.has(k) && d.id !== word.id) { seen.add(k); opts.push(d); }
      if (opts.length === 4) break;
    }
    return { word, options: shuffle(opts) };
  });
}

export function Quiz({ words: raw, distractors: rawD, scope }: { words: Word[]; distractors: Word[]; scope: string }) {
  const t = useT();
  const words = useFixedWords(raw);
  const distractors = useFixedWords(rawD);
  const transLang = useSettings((s) => s.transLang);
  const user = useAuth((s) => s.user);
  const recordAnswer = useProgress((s) => s.recordAnswer);
  const [mode, setMode] = useState<Mode>('meaning');
  const [count, setCount] = useState(10);
  const [qs, setQs] = useState<Question[] | null>(null);
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [answers, setAnswers] = useState<{ word: Word; ok: boolean }[]>([]);
  const started = useRef(0);

  const pool = useMemo(() => (distractors.length >= 4 ? distractors : words), [distractors, words]);
  useEffect(() => { setQs(null); }, [words]);

  const start = () => {
    setQs(buildQuestions(words, pool, Math.min(count, words.length), mode, transLang));
    setI(0); setPicked(null); setAnswers([]); started.current = Date.now();
  };

  const q = qs?.[i];
  useEffect(() => {
    if (q && mode === 'listening') void playSound(wordSound(q.word));
    return () => stopSound(); // next question → the previous word stops at once
  }, [q, mode]);

  const finished = qs && i >= qs.length;
  useEffect(() => {
    if (!finished || !qs) return;
    recordQuiz(mode, qs.length, answers.filter((a) => a.ok).length); // the progress page (a guest's too)
    if (!user) return;
    api('/quiz/results', {
      body: { scope, mode, total: qs.length, correct: answers.filter((a) => a.ok).length, duration_sec: Math.round((Date.now() - started.current) / 1000) },
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished]);

  if (!qs) {
    return (
      <div className="card stack" style={{ maxWidth: 560, margin: '0 auto' }}>
        <label className="field">{t('quiz.mode')}
          <select className="select" value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
            {(['meaning', 'reverse', 'reading', 'listening'] as Mode[]).map((m) => <option key={m} value={m}>{t(`quiz.mode.${m}`)}</option>)}
          </select>
        </label>
        <label className="field">{t('quiz.count')}
          <select className="select" value={count} onChange={(e) => setCount(Number(e.target.value))}>
            {[5, 10, 20, 30, 50].map((n) => <option key={n} value={n}>{Math.min(n, words.length)}</option>)}
          </select>
        </label>
        <button className="btn primary" onClick={start} disabled={words.length === 0}>{t('quiz.start')}</button>
        {!user && <p className="small muted" style={{ margin: 0 }}>{t('quiz.savedHint')}</p>}
      </div>
    );
  }

  if (finished) {
    const ok = answers.filter((a) => a.ok).length;
    const wrong = answers.filter((a) => !a.ok);
    return (
      <div className="card stack" style={{ maxWidth: 640, margin: '0 auto', textAlign: 'center' }}>
        <div style={{ fontSize: 48 }}>{ok === answers.length ? <Icon n="trophy" /> : ok / answers.length >= 0.7 ? <Icon n="party" /> : <Icon n="zap" />}</div>
        <h2>{t('quiz.result', { c: ok, t: answers.length })}</h2>
        {wrong.length > 0 && (
          <div style={{ textAlign: 'left' }}>
            <h3 style={{ marginBottom: 8 }}>{t('quiz.mistakes')}</h3>
            {wrong.map(({ word }) => (
              <div key={word.id} className="row" style={{ padding: '6px 0', borderTop: '1px solid var(--line)' }}>
                <b className="jp" style={{ fontSize: 18 }}>{word.word}</b>
                <span className="jp muted">{word.reading}</span>
                <span>— {word.tr[transLang]}</span>
              </div>
            ))}
          </div>
        )}
        <div className="row" style={{ justifyContent: 'center' }}>
          <button className="btn primary" onClick={start}>{t('quiz.again')}</button>
          <button className="btn" onClick={() => setQs(null)}>{t('common.back')}</button>
        </div>
      </div>
    );
  }

  const answer = (w: Word) => {
    if (picked) return;
    const ok = w.id === q!.word.id;
    setPicked(w.id);
    recordAnswer(q!.word.id, ok);
    setAnswers((a) => [...a, { word: q!.word, ok }]);
    if (mode !== 'listening') void playSound(wordSound(q!.word));
  };
  const label = (w: Word) => (mode === 'meaning' ? w.tr[transLang] : mode === 'reading' ? w.reading : w.word);

  return (
    <div style={{ maxWidth: 720, margin: '0 auto' }}>
      <div className="row" style={{ marginBottom: 10 }}>
        <span className="chip gray">{t('quiz.question', { i: i + 1, n: qs.length })}</span>
        <div className="spacer" />
        <div className="bar" style={{ width: 200 }}><span className="known" style={{ width: `${(i / qs.length) * 100}%` }} /></div>
      </div>
      <div className="card">
        <div className="quiz-q">
          {mode === 'listening' ? (
            <div className="stack" style={{ alignItems: 'center' }}>
              <p className="muted">{t('quiz.listen')}</p>
              <AudioButton sound={wordSound(q!.word)} label={<Icon n="play" />} />
            </div>
          ) : mode === 'reverse' ? (
            <div style={{ fontSize: 26, fontWeight: 650 }}>{q!.word.tr[transLang]}</div>
          ) : (
            <div className="big">{q!.word.word}</div>
          )}
          {picked && <div className="jp muted" style={{ marginTop: 8 }}>{q!.word.reading} — {q!.word.tr[transLang]}</div>}
        </div>
        <div className="options">
          {q!.options.map((o) => (
            <button key={o.id} disabled={!!picked} onClick={() => answer(o)}
              className={`option ${mode !== 'meaning' ? 'jp' : ''} ${picked && o.id === q!.word.id ? 'right' : ''} ${picked === o.id && o.id !== q!.word.id ? 'wrong' : ''}`}>
              {label(o)}
            </button>
          ))}
        </div>
        {picked && (
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
            <button className="btn primary" autoFocus onClick={() => { setPicked(null); setI(i + 1); }}>
              {i + 1 === qs.length ? t('quiz.finish') : t('quiz.next')} →
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
