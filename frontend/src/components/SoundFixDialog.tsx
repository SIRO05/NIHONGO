import { createPortal } from 'react-dom';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '@/i18n';
import { ApiError } from '@/lib/api';
import {
  findClip, fixOf, mmss, pieceUrl, revertFix, saveFix, sendFlag, useAudioFixes, type AudioFlagRow, type Clip, type SoundFix,
} from '@/lib/audioFixes';
import { audioSrc, synthAudio, uploadAudio, type UserAudio } from '@/lib/userAudio';
import { useRecorder } from '@/hooks/useRecorder';
import { useAuth } from '@/store/auth';
import { playSound, stopSound, type Sound } from './AudioButton';
import { Icon, IconText } from '@/components/Icon';

/**
 * «⚑ Неверный звук» of a word / example. Two ways, as the user chooses:
 *  • «Отправить на рассмотрение» — the admin, the teachers and the book's owner see it in «Исправление ресурсов»
 *    and fix it for everyone;
 *  • «Исправить самому» — the user fixes it; the fix holds only in their account (at their own responsibility).
 *    Whoever may fix it for everyone (admin, teacher, the book's owner) chooses «для всех».
 * A fix: the clip's bounds moved on the book's track (a waveform with two handles; «🔎 найти автоматически» lets the
 * speech recognition find the word near the clip), the sound synthesised again, a file or a recording of one's own;
 * «вернуть исходный» removes it.
 */
export default function SoundFixDialog({ sound, onClose, flag, forAll = false }: {
  sound: Sound; onClose: () => void; flag?: AudioFlagRow; forAll?: boolean;
}) {
  const t = useT();
  const user = useAuth((s) => s.user);
  const fix = sound.fix as SoundFix;
  const current = useAudioFixes((s) => s.byKey.get(fix.key));
  const canAll = !!user && (user.role === 'admin' || user.role === 'teacher' || !!fix.own || !!flag);
  const [tab, setTab] = useState<'review' | 'fix'>(flag || forAll ? 'fix' : 'review');
  const [scope, setScope] = useState<'user' | 'global'>(flag || forAll ? 'global' : 'user');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [candidate, setCandidate] = useState<UserAudio | null>(null); // a recording / synthesis waiting to be saved
  const rec = useRecorder();
  useEffect(() => () => stopSound(), []);

  const fail = (e: unknown) => setMsg({ ok: false, text: e instanceof ApiError && e.status ? e.message : t('af.error') });
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      if (ok) setMsg({ ok: true, text: ok });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const done = (text: string) => { setMsg({ ok: true, text }); setCandidate(null); };
  const saveClip = (c: Clip) => run(async () => { await saveFix(fix, scope, { clip: c }, flag?.id); done(t(scope === 'global' ? 'af.savedAll' : 'af.savedMine')); });
  const saveAudio = (a: UserAudio) => run(async () => { await saveFix(fix, scope, { audioId: a.id }, flag?.id); done(t(scope === 'global' ? 'af.savedAll' : 'af.savedMine')); });
  const original: Sound = { ...sound, fix: undefined };

  // on top of the page (a lesson's bottom sheet is transformed: «fixed» inside it would be clipped)
  return createPortal((
    <div className="modal-back" onClick={onClose}>
      <div className="modal stack sound-fix" style={{ gap: 10, width: 'min(640px, 100%)' }} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <b><Icon n="flag" /> {t('af.title')}</b>
          <button className="btn sm ghost icon" onClick={onClose} aria-label={t('common.close')}><Icon n="close" /></button>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <span className="jp" style={{ fontSize: 20 }}>{fix.label}</span>
          {fix.reading && fix.reading !== fix.label && <span className="jp muted">{fix.reading}</span>}
          <button className="btn sm" onClick={() => void playSound(sound)}><Icon n="play" /> {t(current ? 'af.playFixed' : 'af.playNow')}</button>
          {current && <button className="btn sm ghost" onClick={() => void playSound(original)}><Icon n="play" /> {t('af.playOriginal')}</button>}
        </div>
        <SourceHint fix={fix} />
        {current && (
          <div className="card small row" style={{ gap: 8, padding: 8, flexWrap: 'wrap' }}>
            <span><Icon n="check" /> {t(current.scope === 'global' ? 'af.fixedAll' : 'af.fixedMine')}</span>
            {(current.mine || (current.scope === 'global' && canAll && (user?.role === 'admin' || user?.role === 'teacher'))) && (
              <button className="btn sm ghost" disabled={busy} onClick={() => run(() => revertFix(current.id), t('af.reverted'))}>↺ {t('af.revert')}</button>
            )}
          </div>
        )}

        {!user ? (
          <p className="small" style={{ margin: 0 }}>{t('af.login')} <Link to="/login" onClick={onClose}>{t('nav.login')}</Link></p>
        ) : (
          <>
            {!flag && (
              <div className="tabs" style={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}>
                <button className={tab === 'review' ? 'active' : ''} onClick={() => setTab('review')}><Icon n="mail" /> {t('af.toReview')}</button>
                <button className={tab === 'fix' ? 'active' : ''} onClick={() => setTab('fix')}><Icon n="wrench" /> {t('af.fixSelf')}</button>
              </div>
            )}

            {tab === 'review' && (
              <div className="stack" style={{ gap: 6 }}>
                <p className="small muted" style={{ margin: 0 }}>{t('af.reviewHint')}</p>
                <textarea className="input" rows={2} maxLength={500} value={note} placeholder={t('af.notePh')} onChange={(e) => setNote(e.target.value)} />
                <button className="btn primary" disabled={busy} style={{ alignSelf: 'flex-start' }}
                  onClick={() => run(() => sendFlag(fix, fixedUrlOf(sound), note), t('af.sent'))}><Icon n="mail" /> {t('af.send')}</button>
              </div>
            )}

            {tab === 'fix' && (
              <div className="stack" style={{ gap: 10 }}>
                {canAll ? (
                  <div className="row small" style={{ gap: 12, flexWrap: 'wrap' }}>
                    <label className="row" style={{ gap: 4 }}><input type="radio" checked={scope === 'user'} onChange={() => setScope('user')} /> {t('af.scopeMine')}</label>
                    <label className="row" style={{ gap: 4 }}><input type="radio" checked={scope === 'global'} onChange={() => setScope('global')} /> {t('af.scopeAll')}</label>
                  </div>
                ) : <p className="small muted" style={{ margin: 0 }}><Icon n="alert" /> {t('af.selfHint')}</p>}

                {fix.clip && (fix.book || fix.lib) && (
                  <ClipEditor fix={fix} clip={current?.kind === 'clip' ? { src: current.src, s: current.start, e: current.end } : fix.clip}
                    text={fix.reading || fix.label} written={fix.label} busy={busy} onSave={saveClip} onError={fail} />
                )}

                <div className="stack" style={{ gap: 6 }}>
                  <b className="small">{t('af.other')}</b>
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    <button className="btn sm" disabled={busy} onClick={() => run(async () => {
                      const a = await synthAudio(fix.label, fix.reading ?? '', `🤖 ${fix.label}`);
                      setCandidate(a);
                      void playSound({ url: audioSrc(a) });
                    })}><Icon n="bot" /> {t('af.synth')}</button>
                    <label className="btn sm" style={{ cursor: 'pointer' }}>⬆ {t('af.upload')}
                      <input type="file" accept="audio/*" hidden onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void run(async () => setCandidate(await uploadAudio(f, `${fix.label} · ${f.name}`)));
                      }} />
                    </label>
                    {rec.supported && (rec.state === 'recording'
                      ? <button className="btn sm danger" onClick={() => void rec.stop().then((b) => b && run(async () => setCandidate(await uploadAudio(b, `🎙 ${fix.label}`))))}><Icon n="stop" /> {t('af.stop')} {rec.seconds}s</button>
                      : <button className="btn sm" disabled={busy} onClick={() => void rec.start()}><Icon n="mic" /> {t('af.record')}</button>)}
                  </div>
                  {rec.state === 'denied' && <span className="small bad">{t('af.micDenied')}</span>}
                  {candidate && (
                    <div className="row card" style={{ gap: 6, padding: 8, flexWrap: 'wrap' }}>
                      <span className="small"><IconText text={candidate.label} /></span>
                      <button className="btn sm" onClick={() => void playSound({ url: audioSrc(candidate) })}><Icon n="play" /></button>
                      <button className="btn sm primary" disabled={busy} onClick={() => saveAudio(candidate)}><Icon n="check" /> {t(scope === 'global' ? 'af.useAll' : 'af.useMine')}</button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
        {msg && <p className={`small ${msg.ok ? 'good' : 'bad'}`} style={{ margin: 0 }}>{msg.text}</p>}
      </div>
    </div>
  ), document.body);
}

/** What played (for the reviewer): the corrected address or the original one. */
function fixedUrlOf(s: Sound): string {
  const r = fixOf(s.fix);
  if (r?.kind === 'clip' && s.fix) return pieceUrl(s.fix, { src: r.src, s: r.start, e: r.end }) ?? '';
  if (s.fix?.clip) return pieceUrl(s.fix, s.fix.clip) ?? '';
  return s.url ?? s.path ?? (s.text ? `tts:${s.text}` : '');
}

const PAD = 4; // seconds of the track shown before and after the clip

/** The clip on its track: the waveform with the selection between two handles that are dragged (or set by a tap). */
/** Where the sound comes from: «вырезан из 0012.mp3 с 0:45 по 0:47» with the original around it, or what made it. */
function SourceHint({ fix }: { fix: SoundFix }) {
  const t = useT();
  const c = fix.clip;
  if (fix.hint && c && (fix.book || fix.lib)) {
    const around = { src: c.src, s: Math.max(0, c.s - 5), e: c.e + 5 };
    return (
      <div className="card small row" style={{ gap: 8, padding: 8, flexWrap: 'wrap' }}>
        <span><Icon n="cut" /> {fix.hint}</span>
        <button className="btn sm ghost" onClick={() => void playSound({ url: pieceUrl(fix, around)! })}><Icon n="play" /> {t('af.playAround')}</button>
      </div>
    );
  }
  if (c && (fix.book || fix.lib)) {
    const file = c.src.split('+').map((x) => x.replace(/^a\//, '')).join(' + ');
    const around = { src: c.src, s: Math.max(0, c.s - 5), e: c.e + 5 };
    return (
      <div className="card small row" style={{ gap: 8, padding: 8, flexWrap: 'wrap' }}>
        <span><Icon n="cut" /> {t('af.cutFrom', { file, s: mmss(c.s), e: mmss(c.e) })}</span>
        <button className="btn sm ghost" onClick={() => void playSound({ url: pieceUrl(fix, around)! })}><Icon n="play" /> {t('af.playAround')}</button>
      </div>
    );
  }
  if (!fix.credit) return null;
  return <div className="card small" style={{ padding: 8 }}>ⓘ {fix.credit === 'tts' ? t('af.fromTts') : t('af.fromRecording', { who: fix.credit })}</div>;
}

function ClipEditor({ fix, clip, text, written, busy, onSave, onError }: {
  fix: SoundFix; clip: Clip; text: string; written: string; busy: boolean; onSave: (c: Clip) => void; onError: (e: unknown) => void;
}) {
  const t = useT();
  const [win, setWin] = useState({ from: Math.max(0, clip.s - PAD), to: clip.e + PAD });
  const [sel, setSel] = useState<[number, number]>([clip.s, clip.e]);
  const [buf, setBuf] = useState<AudioBuffer | null>(null);
  const [state, setState] = useState<'load' | 'ok' | 'error'>('load');
  const [finding, setFinding] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<0 | 1 | null>(null);
  const ctx = useRef<AudioContext | null>(null);
  const node = useRef<AudioBufferSourceNode | null>(null);

  useEffect(() => {
    let alive = true;
    setState('load');
    (async () => {
      const res = await fetch(pieceUrl(fix, { src: clip.src, s: win.from, e: win.to })!, { credentials: 'include' });
      if (!res.ok) throw new Error(String(res.status));
      ctx.current ??= new AudioContext();
      const b = await ctx.current.decodeAudioData(await res.arrayBuffer());
      if (alive) { setBuf(b); setState('ok'); }
    })().catch(() => alive && setState('error'));
    return () => { alive = false; };
  }, [fix.book, fix.lib, clip.src, win.from, win.to]);
  useEffect(() => () => { node.current?.stop(); void ctx.current?.close(); }, []);

  // the waveform: the loudest sample of every column; the selection shaded
  useEffect(() => {
    const c = canvas.current;
    if (!c || !buf) return;
    const w = (c.width = c.clientWidth * devicePixelRatio);
    const h = (c.height = 110 * devicePixelRatio);
    const g = c.getContext('2d')!;
    const data = buf.getChannelData(0);
    const span = win.to - win.from;
    const x = (sec: number) => ((sec - win.from) / span) * w;
    const css = getComputedStyle(c);
    g.clearRect(0, 0, w, h);
    g.fillStyle = css.getPropertyValue('--accent-soft') || 'rgba(120,120,255,.18)';
    g.fillRect(x(sel[0]), 0, x(sel[1]) - x(sel[0]), h);
    g.fillStyle = css.getPropertyValue('--muted') || '#888';
    const per = Math.max(1, Math.floor(data.length / w));
    for (let i = 0; i < w; i++) {
      let m = 0;
      for (let j = i * per; j < (i + 1) * per && j < data.length; j++) m = Math.max(m, Math.abs(data[j]));
      const bar = Math.max(1, m * h * 0.95);
      g.fillRect(i, (h - bar) / 2, 1, bar);
    }
    g.fillStyle = css.getPropertyValue('--accent') || '#5b5bd6';
    for (const s of sel) g.fillRect(x(s) - devicePixelRatio, 0, 2 * devicePixelRatio, h);
  }, [buf, sel, win]);

  const at = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return win.from + ((e.clientX - r.left) / r.width) * (win.to - win.from);
  };
  const move = (k: 0 | 1, sec: number) => setSel(([a, b]) => {
    const v = Math.min(win.to, Math.max(win.from, sec));
    return k === 0 ? [Math.min(v, b - 0.05), b] : [a, Math.max(v, a + 0.05)];
  });
  const play = (a: number, b: number) => {
    if (!buf || !ctx.current) return;
    stopSound();
    node.current?.stop();
    const n = ctx.current.createBufferSource();
    n.buffer = buf;
    n.connect(ctx.current.destination);
    n.start(0, Math.max(0, a - win.from), Math.max(0.05, b - a));
    node.current = n;
  };
  const auto = async () => {
    setFinding(true);
    try {
      const r = await findClip(fix.book!, { src: clip.src, s: sel[0], e: sel[1] }, text, written);
      setSel([r.start, r.end]);
      if (r.start < win.from || r.end > win.to) setWin({ from: Math.max(0, r.start - PAD), to: r.end + PAD });
      play(r.start, r.end);
    } catch (e) {
      onError(e);
    } finally {
      setFinding(false);
    }
  };

  return (
    <div className="stack" style={{ gap: 6 }}>
      <b className="small">{t('af.bounds')}</b>
      {state === 'error' ? <span className="small bad">{t('af.noTrack')}</span> : (
        <canvas ref={canvas} className="wave" style={{ width: '100%', height: 110, touchAction: 'none', cursor: 'ew-resize', opacity: state === 'load' ? 0.4 : 1 }}
          onPointerDown={(e) => {
            const s = at(e);
            drag.current = Math.abs(s - sel[0]) < Math.abs(s - sel[1]) ? 0 : 1;
            e.currentTarget.setPointerCapture(e.pointerId);
            move(drag.current, s);
          }}
          onPointerMove={(e) => drag.current !== null && move(drag.current, at(e))}
          onPointerUp={() => { if (drag.current !== null) play(sel[0], sel[1]); drag.current = null; }} />
      )}
      <div className="row small" style={{ gap: 6, flexWrap: 'wrap' }}>
        <span className="muted">{sel[0].toFixed(2)} – {sel[1].toFixed(2)} s</span>
        {([[0, -0.05], [0, 0.05], [1, -0.05], [1, 0.05]] as const).map(([k, d]) => (
          <button key={`${k}${d}`} className="btn sm ghost" onClick={() => move(k, sel[k] + d)}>{k === 0 ? '⇤' : '⇥'}{d > 0 ? '+' : '−'}</button>
        ))}
        <button className="btn sm ghost" onClick={() => setWin((w) => ({ from: Math.max(0, w.from - PAD), to: w.to + PAD }))}>⟷ {t('af.wider')}</button>
      </div>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        <button className="btn sm" disabled={!buf} onClick={() => play(sel[0], sel[1])}><Icon n="play" /> {t('af.playSel')}</button>
        {fix.book && !clip.src.includes('+') && <button className="btn sm" disabled={finding || busy} onClick={() => void auto()}>{finding ? <Icon n="refresh" className="spin" /> : <Icon n="search" />} {t('af.auto')}</button>}
        <button className="btn sm primary" disabled={busy} onClick={() => onSave({ src: clip.src, s: +sel[0].toFixed(2), e: +sel[1].toFixed(2) })}><Icon n="check" /> {t('af.saveBounds')}</button>
      </div>
    </div>
  );
}
