import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useSettings } from '@/store/settings';
import { useT } from '@/i18n';
import { bookAsset, type Track } from '@/lib/books';
import { clock } from '@/lib/format';
import { Link } from 'react-router-dom';
import { fixedUrl, useAudioFixes, type SoundFix } from '@/lib/audioFixes';
import { deleteAudio, uploadAudio, type UserAudio } from '@/lib/userAudio';
import { useRecorder } from '@/hooks/useRecorder';
import { useAuth } from '@/store/auth';
import { Icon } from '@/components/Icon';
const SoundFixDialog = lazy(() => import('@/components/SoundFixDialog'));

const SPEEDS = [0.6, 0.75, 0.9, 1, 1.1, 1.25];
type Mode = 'free' | 'phrases' | 'shadowing' | 'dictation';

const norm = (s: string) =>
  s.replace(/[\s、。，．,.！？!?「」『』（）()…・ー〜~：:]/g, '').replace(/[Ａ-Ｚ]/g, '').replace(/^[A-ZＡ-Ｚ]/, '');

/** Character-level similarity (LCS based), for dictation feedback. */
function similarity(a: string, b: string) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return 0;
  const dp = Array(y.length + 1).fill(0);
  for (let i = 1; i <= x.length; i++) {
    let prev = 0;
    for (let j = 1; j <= y.length; j++) {
      const tmp = dp[j];
      dp[j] = x[i - 1] === y[j - 1] ? prev + 1 : Math.max(dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return Math.round((dp[y.length] / Math.max(x.length, y.length)) * 100);
}

/**
 * Listening player: speed, A–B loop, phrase-by-phrase navigation (phrases = speech between pauses),
 * shadowing (auto pause after each phrase), transcript hidden until requested, dictation, self-recording.
 */
/** `onNext`: the lesson has a next track — with 「подряд」 on it starts when this one ends (JLPT listening). */
export function AudioPlayer({ bookId, track, onAddCard, onOpenPage, onNext, exam = false, autoStart = false, fix }: {
  bookId: string; track: Track; onAddCard?: () => void; onOpenPage?: (p: number) => void; onNext?: () => void; exam?: boolean; autoStart?: boolean;
  fix?: SoundFix; // what the track is, for «⚑» and its corrections (UnitPage: trackFix)
}) {
  const t = useT();
  // a corrected track (for everyone, or by this user for themselves) plays instead of the book's file
  const corrected = useAudioFixes((s) => (fix ? s.byKey.get(fix.key) : undefined));
  const src = (corrected && fixedUrl(fix)) || bookAsset(bookId, track.file);
  const [fixing, setFixing] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(track.duration || 0);
  const [speed, setSpeed] = useState(1);
  const [loop, setLoop] = useState<[number | null, number | null]>([null, null]);
  const [mode, setMode] = useState<Mode>('free');
  const [phrase, setPhrase] = useState(0);
  const [showScript, setShowScript] = useState(false);
  const [typed, setTyped] = useState('');
  const [score, setScore] = useState<number | null>(null);
  const [added, setAdded] = useState(false);
  const autoNext = useSettings((s) => s.autoNext) ?? { exam: true, book: false };
  const setSettings = useSettings((s) => s.set);
  const chain = exam ? autoNext.exam : autoNext.book;
  const stopAt = useRef<number | null>(null);
  const shadowTimer = useRef<ReturnType<typeof setTimeout>>();
  // the phrases of the book's file do not fit a corrected one: then it is one phrase
  const segs = useMemo(() => (track.segments?.length && !corrected ? track.segments : [[0, (corrected ? 0 : track.duration) || 0]] as [number, number][]), [track, corrected]);

  // reset when the track changes
  useEffect(() => {
    setPlaying(false); setTime(0); setLoop([null, null]); setPhrase(0); setShowScript(false); setTyped(''); setScore(null); setAdded(false);
    stopAt.current = null;
    clearTimeout(shadowTimer.current);
  }, [track.id, bookId]);
  useEffect(() => { if (audio.current) audio.current.playbackRate = speed; }, [speed]);
  useEffect(() => () => clearTimeout(shadowTimer.current), []);

  const a = () => audio.current!;
  const playRange = (from: number, to: number | null) => {
    clearTimeout(shadowTimer.current);
    a().currentTime = from;
    stopAt.current = to;
    void a().play();
  };
  const playPhrase = (i: number) => {
    const k = Math.max(0, Math.min(segs.length - 1, i));
    setPhrase(k);
    playRange(segs[k][0], segs[k][1]);
  };

  const onTime = () => {
    const now = a().currentTime;
    setTime(now);
    const [A, B] = loop;
    if (A !== null && B !== null && now >= B) { a().currentTime = A; return; }
    if (stopAt.current !== null && now >= stopAt.current) {
      a().pause();
      stopAt.current = null;
      if (mode === 'shadowing') {
        // pause long enough to repeat the phrase aloud, then continue with the next one
        const len = (segs[phrase][1] - segs[phrase][0]) / speed;
        if (phrase + 1 < segs.length) shadowTimer.current = setTimeout(() => playPhrase(phrase + 1), len * 1300 + 600);
      }
    }
    if (mode === 'free') {
      const k = segs.findIndex(([s, e]) => now >= s && now < e);
      if (k >= 0 && k !== phrase) setPhrase(k);
    }
  };

  const toggle = () => {
    if (playing) { a().pause(); clearTimeout(shadowTimer.current); return; }
    if (mode === 'free') { stopAt.current = null; void a().play(); } else playPhrase(phrase);
  };
  const setMarker = () => {
    const now = a().currentTime;
    if (loop[0] === null || loop[1] !== null) setLoop([now, null]);
    else if (now > loop[0]) setLoop([loop[0], now]);
  };

  const pct = duration ? (time / duration) * 100 : 0;
  return (
    <div className="player stack" style={{ gap: 10 }}>
      <audio ref={audio} src={src} preload="metadata"
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); if (chain && mode === 'free' && onNext) onNext(); }}
        onTimeUpdate={onTime} onLoadedMetadata={() => { setDuration(a().duration); if (autoStart) void a().play().catch(() => {}); }} />
      <div className="row" style={{ gap: 8 }}>
        <button className="btn primary icon" onClick={toggle} aria-label="play">{playing ? <Icon n="pause" /> : <Icon n="play" />}</button>
        <div style={{ flex: 1, minWidth: 120 }}>
          <div className="seek" onClick={(e) => {
            const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
            a().currentTime = ((e.clientX - r.left) / r.width) * duration; stopAt.current = null;
          }}>
            {loop[0] !== null && <span className="loop" style={{ left: `${(loop[0] / duration) * 100}%`, width: `${(((loop[1] ?? time) - loop[0]) / duration) * 100}%` }} />}
            {segs.map(([s], i) => <span key={i} className="tick" style={{ left: `${(s / duration) * 100}%` }} />)}
            <span className="fill" style={{ width: `${pct}%` }} />
          </div>
          <div className="row small muted" style={{ justifyContent: 'space-between' }}>
            <span>{clock(time)} / {clock(duration)}</span>
            <span>{t('player.phrase', { i: phrase + 1, n: segs.length })}</span>
          </div>
        </div>
      </div>

      {onNext !== undefined && (
        <label className="row small" style={{ gap: 6, cursor: 'pointer' }} title={t('player.chainHint')}>
          <input type="checkbox" checked={chain} onChange={(e) => setSettings({ autoNext: { ...autoNext, [exam ? 'exam' : 'book']: e.target.checked } })} />
          <Icon n="next" /> {t('player.chain')}
        </label>
      )}
      <div className="row" style={{ gap: 6 }}>
        <button className="btn sm" onClick={() => { a().currentTime = Math.max(0, a().currentTime - 3); }}>↺ 3s</button>
        <button className="btn sm" title={t('player.prevPhrase')} onClick={() => playPhrase(phrase - 1)}><Icon n="prev" /></button>
        <button className="btn sm" title={t('player.repeatPhrase')} onClick={() => playPhrase(phrase)}><Icon n="repeat" /></button>
        <button className="btn sm" title={t('player.nextPhrase')} onClick={() => playPhrase(phrase + 1)}><Icon n="next" /></button>
        <button className={`btn sm ${loop[0] !== null ? 'warn' : ''}`} onClick={setMarker}>
          {loop[0] === null ? 'A' : loop[1] === null ? 'B' : <>A–B <Icon n="check" /></>}
        </button>
        {loop[0] !== null && <button className="btn sm ghost" onClick={() => setLoop([null, null])}><Icon n="close" /></button>}
        <div className="spacer" />
        <select className="select inline small" value={speed} title={t('player.speed')} onChange={(e) => setSpeed(Number(e.target.value))}>
          {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
        </select>
      </div>

      <div className="tabs" style={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}>
        {(['free', 'phrases', 'shadowing', 'dictation'] as Mode[]).map((m) => (
          <button key={m} className={mode === m ? 'active' : ''} onClick={() => { setMode(m); a().pause(); clearTimeout(shadowTimer.current); }}>
            {m === 'free' ? t('player.modeFree') : m === 'phrases' ? t('player.modePhrases') : m === 'shadowing' ? t('player.shadowing') : t('player.dictation')}
          </button>
        ))}
      </div>
      {mode === 'shadowing' && <p className="small muted" style={{ margin: 0 }}>{t('player.shadowHint')}</p>}

      {mode === 'dictation' && (
        <div className="stack" style={{ gap: 8 }}>
          <p className="small muted" style={{ margin: 0 }}>{t('player.dictHint')}</p>
          <textarea className="input jp" rows={3} value={typed} onChange={(e) => { setTyped(e.target.value); setScore(null); }} />
          <div className="row">
            <button className="btn sm" onClick={() => playPhrase(phrase)}><Icon n="repeat" /> {t('player.repeatPhrase')}</button>
            <button className="btn sm primary" disabled={!typed.trim() || !track.script} onClick={() => { setScore(similarity(typed, track.script ?? '')); setShowScript(true); }}>{t('player.check')}</button>
            {score !== null && <span className={`chip ${score >= 80 ? 'good' : score >= 50 ? 'warn' : 'bad'}`}>{t('player.accuracy', { p: score })}</span>}
          </div>
        </div>
      )}

      <div className="stack" style={{ gap: 6 }}>
        <div className="row">
          <b className="small">{t('player.transcript')}</b>
          <div className="spacer" />
          {track.script && <button className="btn sm ghost" onClick={() => setShowScript((s) => !s)}>{showScript ? t('player.hideTranscript') : t('player.showTranscript')}</button>}
        </div>
        {!track.script && track.scriptPage && onOpenPage ? (
          <div className="stack" style={{ gap: 6 }}>
            <p className="small muted" style={{ margin: 0 }}>{t('player.scriptOnPage')}</p>
            <button className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={() => onOpenPage(track.scriptPage!)}><Icon n="file" /> {t('unit.page', { n: track.scriptPage })}</button>
          </div>
        ) : !track.script ? <p className="small muted" style={{ margin: 0 }}>{t('player.noScript')}</p>
          : showScript ? <div className="script jp">{track.script}</div>
          : <p className="small muted" style={{ margin: 0 }}>{t('player.transcriptHint')}</p>}
      </div>

      <div className="row">
        <Recorder label={fix?.label ?? track.label ?? track.id} />
        {fix && (
          <button className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setFixing(true)}>
            <Icon n="flag" /> {t('af.trackFix')}{corrected ? <> · <Icon n="check" /> {t(corrected.scope === 'global' ? 'af.fixedAll' : 'af.fixedMine')}</> : ''}
          </button>
        )}
        {fixing && fix && (
          <Suspense fallback={null}>
            <SoundFixDialog sound={{ url: bookAsset(bookId, track.file), fix }} onClose={() => setFixing(false)} />
          </Suspense>
        )}
        <div className="spacer" />
        {onAddCard && (
          <button className="btn sm" disabled={added} onClick={() => { onAddCard(); setAdded(true); }}>{added ? t('player.added') : t('player.toCard')}</button>
        )}
      </div>
    </div>
  );
}

/** Record yourself (shadowing self-check). The recording is kept only here until «Сохранить» puts it into «Мои записи»
 *  (the account, on the server); «Удалить» removes it — from the server too, for good, after a confirmation. */
function Recorder({ label }: { label: string }) {
  const t = useT();
  const user = useAuth((s) => s.user);
  const rec = useRecorder();
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [saved, setSaved] = useState<UserAudio | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  if (!rec.supported) return null;
  const drop = () => { if (url) URL.revokeObjectURL(url); setUrl(null); setBlob(null); setSaved(null); };
  const remove = async () => {
    if (saved) {
      if (!window.confirm(t('player.deleteAsk'))) return;
      setBusy(true);
      try {
        await deleteAudio(saved.id);
        setMsg({ ok: true, text: t('player.deletedServer') });
      } catch {
        setMsg({ ok: false, text: t('af.error') });
        setBusy(false);
        return;
      }
      setBusy(false);
    } else {
      setMsg({ ok: true, text: t('player.deletedLocal') });
    }
    drop();
  };
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        {rec.state === 'recording'
          ? <button className="btn sm danger" onClick={() => void rec.stop().then((b) => { if (!b) return; drop(); setBlob(b); setUrl(URL.createObjectURL(b)); setMsg(null); })}><Icon n="stop" /> {t('player.stopRec')} {rec.seconds}s</button>
          : <button className="btn sm" onClick={() => void rec.start()}>{t('player.record')}</button>}
        {url && <audio src={url} controls style={{ height: 32, maxWidth: 200 }} aria-label={t('player.myRec')} />}
        {blob && !saved && user && (
          <button className="btn sm" disabled={busy} onClick={() => {
            setBusy(true);
            uploadAudio(blob, `🎙 ${label} · ${new Date().toLocaleString()}`)
              .then((a) => { setSaved(a); setMsg({ ok: true, text: t('player.savedMine') }); })
              .catch(() => setMsg({ ok: false, text: t('af.error') })).finally(() => setBusy(false));
          }}><Icon n="save" /> {t('player.save')}</button>
        )}
        {blob && <button className="btn sm danger" disabled={busy} onClick={() => void remove()}><Icon n="trash" /> {t('rec.delete')}</button>}
      </div>
      {rec.state === 'denied' && <span className="small bad">{t('af.micDenied')}</span>}
      {msg && <span className={`small ${msg.ok ? 'good' : 'bad'}`}>{msg.text}{saved && msg.ok ? <> · <Link to="/recordings">{t('rec.title')}</Link></> : null}</span>}
    </div>
  );
}
