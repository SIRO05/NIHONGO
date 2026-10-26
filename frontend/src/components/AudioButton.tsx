import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { useT } from '@/i18n';
import { audioUrl } from '@/lib/content';
import { useSettings } from '@/store/settings';
import { fixedUrl, useAudioFixes, type SoundFix } from '@/lib/audioFixes';

const SoundFixDialog = lazy(() => import('./SoundFixDialog'));

/**
 * What a 🔊 button plays: a recorded file if there is one, otherwise `text` spoken by the device (speech synthesis).
 * Give the device voice kana whenever possible (words: their reading; examples: the reading made at build time) —
 * it never misreads kana, while kanji can be read wrongly (行った: いった / おこなった). `exact: false` marks text
 * that is read from kanji, so the site can say «возможны неточности».
 */
// url: a file of the site itself; fix: what it is the sound of — «⚑ Неверный звук» and its corrections (lib/audioFixes.ts)
export interface Sound { path?: string; url?: string; text?: string; exact?: boolean; book?: string; fix?: SoundFix }

type Notice = 'noVoice' | 'noSpeech' | null;
const useNotice = create<{ notice: Notice; show: (n: Notice) => void }>((set) => ({ notice: null, show: (notice) => set({ notice }) }));

let current: HTMLAudioElement | null = null;
// Every play gets a number; anything still loading from an older play is dropped, so a fast click on the next card
// never lets the previous word "finish speaking" (the voice list loads asynchronously on phones).
let generation = 0;

const isJa = (v: SpeechSynthesisVoice) => v.lang.replace('_', '-').toLowerCase().startsWith('ja');
/** Japanese voices of this device, the better ones first (network/"natural"/Google voices usually sound best). */
export function japaneseVoices(): SpeechSynthesisVoice[] {
  if (!('speechSynthesis' in window)) return [];
  const score = (v: SpeechSynthesisVoice) => (/natural|neural|premium|enhanced/i.test(v.name) ? 0 : /google/i.test(v.name) ? 1 : v.localService ? 3 : 2);
  return speechSynthesis.getVoices().filter(isJa).sort((a, b) => score(a) - score(b));
}

function jaVoice(): Promise<SpeechSynthesisVoice | null> {
  const pick = () => {
    const list = japaneseVoices();
    const chosen = useSettings.getState().voiceURI;
    return list.find((v) => v.voiceURI === chosen) ?? list[0] ?? null;
  };
  if (speechSynthesis.getVoices().length) return Promise.resolve(pick());
  // the voice list loads asynchronously (Chrome, Android)
  return new Promise((resolve) => {
    const done = () => { speechSynthesis.removeEventListener('voiceschanged', done); resolve(pick()); };
    speechSynthesis.addEventListener('voiceschanged', done);
    setTimeout(done, 1500);
  });
}

/** Speak Japanese text with the device's voice; resolves when it ends. Shows how to install a voice if there is none. */
async function speak(text: string, gen: number): Promise<void> {
  if (!('speechSynthesis' in window)) { useNotice.getState().show('noSpeech'); return; }
  speechSynthesis.cancel();
  const voice = await jaVoice();
  if (gen !== generation) return; // another word was opened meanwhile
  if (!voice) { useNotice.getState().show('noVoice'); return; }
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'ja-JP';
  u.voice = voice;
  u.rate = useSettings.getState().speechRate || 0.9;
  return new Promise((resolve) => {
    u.onend = () => resolve();
    u.onerror = (e) => {
      if (e.error !== 'interrupted' && e.error !== 'canceled') useNotice.getState().show('noVoice');
      resolve();
    };
    speechSynthesis.speak(u);
  });
}

/** Is a word / example sound playing now (the time controller counts listening as studying)? */
export function soundPlaying(): boolean {
  return (!!current && !current.paused && !current.ended) || ('speechSynthesis' in window && speechSynthesis.speaking);
}

/** Stop whatever is playing or about to play (called when another card / question / lesson is opened). */
export function stopSound() {
  generation++;
  current?.pause();
  current = null;
  if ('speechSynthesis' in window) speechSynthesis.cancel();
}

/** Only the Japanese part of a text is spoken (cards may hold translations); ～ of grammar patterns is dropped. */
export function japaneseText(text: string): string {
  return text.split('\n').filter((l) => /[ぁ-ヿ一-鿿]/.test(l)).join('。')
    .replace(/[～〜]/g, '').replace(/[A-Za-zА-Яа-яЁё]/g, '').trim();
}

/** Sound for a text from a book card: the kana reading if the learner gave one (exact), else the Japanese part. */
export function textSound(text: string, reading?: string): Sound | null {
  const r = reading?.trim();
  if (r) return { text: r, exact: true };
  const ja = japaneseText(text);
  return ja ? { text: ja, exact: !/[一-鿿々]/.test(ja) } : null;
}

/** The speech speed of the settings for audio files: 0.9 (the device voice's normal pace) = the file as recorded. */
export const fileRate = (speechRate = useSettings.getState().speechRate || 0.9) => Math.min(1.5, Math.max(0.5, speechRate / 0.9));
// moving the slider changes the sound that is playing at once
useSettings.subscribe((st, prev) => {
  if (st.speechRate !== prev.speechRate && current) current.playbackRate = fileRate(st.speechRate);
});

/** Play one sound; starting a new one stops the previous one. Resolves when it has finished. */
export function playSound({ path, url, text, fix }: Sound): Promise<void> {
  stopSound();
  const gen = generation;
  const fixed = fixedUrl(fix); // corrected: for everyone, or by this user for themselves
  if (!fixed && !path && !url) return text ? speak(text, gen) : Promise.resolve();
  const a = new Audio(fixed ?? url ?? audioUrl(path!));
  a.preservesPitch = true; // faster or slower, the voice keeps its pitch
  a.playbackRate = fileRate();
  current = a;
  return new Promise((resolve) => {
    const end = () => resolve();
    a.onended = end;
    a.onpause = end;
    a.onerror = () => (text && gen === generation ? speak(text, gen).then(end) : end()); // missing file → the device voice
    void a.play().catch(() => {});
  });
}

export function AudioButton({ sound, label, onClickCapture, flag = true }: { sound: Sound; label: string; onClickCapture?: () => void; flag?: boolean }) {
  const t = useT();
  const [playing, setPlaying] = useState(false);
  const [fixing, setFixing] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const fixed = useAudioFixes((s) => (sound.fix ? s.byKey.get(sound.fix.key) : undefined));
  const approx = sound.exact === false && !fixed;
  return (
    <span className="audio-wrap">
    <button
      type="button"
      className={`audio-btn ${playing ? 'playing' : ''}`}
      title={approx ? t('tts.approx') : sound.path ? undefined : t('tts.hint')}
      onClick={(e) => {
        e.stopPropagation();
        onClickCapture?.();
        setPlaying(true);
        void playSound(sound).then(() => alive.current && setPlaying(false));
      }}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <path d="M3 10v4h4l5 4V6L7 10H3zm13.5 2A4.5 4.5 0 0 0 14 8v8a4.47 4.47 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z" />
      </svg>
      {label}
      {approx && <sup className="tts-approx" aria-label={t('tts.approx')}>≈</sup>}
      {fixed && <sup className="tts-approx" title={t(fixed.scope === 'global' ? 'af.fixedAll' : 'af.fixedMine')}>✓</sup>}
    </button>
    {/* «⚑ Неверный звук»: sent for review, or fixed by the user for themselves */}
    {flag && sound.fix && (
      <button type="button" className="audio-flag" title={t('af.flag')} aria-label={t('af.flag')}
        onClick={(e) => { e.stopPropagation(); setFixing(true); }}>⚑</button>
    )}
    {fixing && sound.fix && (
      <Suspense fallback={null}><SoundFixDialog sound={sound} onClose={() => setFixing(false)} /></Suspense>
    )}
    </span>
  );
}

/** Mounted once in the layout: explains how to get a Japanese voice when the device has none. */
export function SpeechNotice() {
  const t = useT();
  const { notice, show } = useNotice();
  if (!notice) return null;
  return (
    <div className="speech-notice card" role="alert">
      <b>🔇 {t(notice === 'noVoice' ? 'tts.noVoiceTitle' : 'tts.noSpeechTitle')}</b>
      <p className="small" style={{ margin: '6px 0', whiteSpace: 'pre-line' }}>{t(notice === 'noVoice' ? 'tts.noVoice' : 'tts.noSpeech')}</p>
      <button className="btn sm" onClick={() => show(null)}>OK</button>
    </div>
  );
}

/** Menu 🌐: which Japanese voice of the device reads words and examples, and how fast. */
export function VoiceSettings() {
  const t = useT();
  const { voiceURI, speechRate, set } = useSettings();
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => japaneseVoices());
  useEffect(() => {
    if (!('speechSynthesis' in window)) return;
    const upd = () => setVoices(japaneseVoices());
    speechSynthesis.addEventListener('voiceschanged', upd);
    upd();
    return () => speechSynthesis.removeEventListener('voiceschanged', upd);
  }, []);
  return (
    <div className="stack small" style={{ gap: 6 }}>
      <span>🔊 {t('tts.voice')}</span>
      {voices.length ? (
        <select className="select inline small" value={voiceURI} onChange={(e) => set({ voiceURI: e.target.value })}>
          <option value="">{t('tts.voiceAuto')}</option>
          {voices.map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name}</option>)}
        </select>
      ) : <span className="muted">{t('tts.noVoices')}</span>}
      {/* the speed of every word / example sound (files too, not only the device voice); 0.9 = normal */}
      <label className="row" style={{ gap: 6 }}>{t('tts.rate')}
        <input type="range" min={0.6} max={1.2} step={0.1} value={speechRate} onChange={(e) => set({ speechRate: Number(e.target.value) })} style={{ flex: 1 }} />
        <span style={{ width: 44 }}>×{fileRate(speechRate).toFixed(2)}</span>
      </label>
      {/* «話す速さは、このようになります» — "the speech will be this fast", a recorded file (works without a Japanese voice) */}
      <button className="btn sm" onClick={() => void playSound({ url: `${import.meta.env.BASE_URL}voice-test.mp3`, text: 'はなすはやさは、このようになります。' })}>▶ {t('tts.test')}</button>
      <span className="small muted jp">話す速さは、このようになります。</span>
    </div>
  );
}
