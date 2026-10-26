import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { soundPlaying } from '@/components/AudioButton';
import { api } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { useSettings } from '@/store/settings';
import { addGuestTime } from '@/lib/guestTime';
import { PORTABLE } from '@/lib/portable';

/**
 * Time controller. One provider sends heartbeats for whatever activity the current page declares (useActivity).
 *
 * Only study pages count (activity ≠ 'other'), only while the tab is visible, and only while the user is there:
 * an action (click, key, scroll, touch, mouse) in the last minute, or sound / video playing (listening is studying
 * too). The seconds since the last action are shown at once but kept apart, and sent only when the user acts again —
 * after a minute without any action they are taken back, so being away never ends up in the statistics.
 *
 * Mode «auto» (default): counts by itself. Mode «manual»: counts only after ▶ Старт on the clock in the top bar
 * (TimerClock) and until ⏸; the idle pause works in both modes.
 */
export type Activity = 'kanji_cards' | 'kanji_list' | 'kanji_writing' | 'quiz' | 'listening' | 'reading' | 'grammar' | 'other';
export type TimerState = 'off' | 'idle' | 'counting' | 'stopped'; // off = not a study page / not logged in

const BEAT = 15; // seconds between heartbeats
export const IDLE_AFTER = 60_000;

interface TimerCtx {
  activity: Activity;
  scope: string;
  sessionSeconds: number; // counted in this browser session for the current activity+scope
  totalSeconds: number; // counted in this browser session on all study pages
  state: TimerState;
  running: boolean; // manual mode: ▶ Старт pressed
  setRunning: (on: boolean) => void;
  setCurrent: (a: Activity, scope: string) => void;
}

const Ctx = createContext<TimerCtx>({
  activity: 'other', scope: '', sessionSeconds: 0, totalSeconds: 0, state: 'off', running: false,
  setRunning: () => {}, setCurrent: () => {},
});

const mediaPlaying = () => soundPlaying()
  || [...document.querySelectorAll('audio, video')].some((m) => !(m as HTMLMediaElement).paused && !(m as HTMLMediaElement).ended);

export function StudyTimerProvider({ children }: { children: ReactNode }) {
  const token = useAuth((s) => s.token);
  const mode = useSettings((s) => s.timerMode) ?? 'auto';
  const [current, setCurrentState] = useState<{ activity: Activity; scope: string }>({ activity: 'other', scope: '' });
  const [sessionSeconds, setSessionSeconds] = useState(0);
  const [totalSeconds, setTotalSeconds] = useState(0);
  const [state, setState] = useState<TimerState>('off');
  const [running, setRunning] = useState(false);
  const [quiet, setQuiet] = useState(0); // shown at once, but taken back if the user turns out to be away
  const lastActive = useRef(Date.now());
  const pending = useRef(0); // counted, not sent yet
  const tentative = useRef(0); // since the last action: counted only if the user acts again within a minute
  const cur = useRef(current);
  cur.current = current;
  const counts = useRef(false);
  counts.current = mode === 'auto' || running;

  const send = () => {
    if (pending.current <= 0) return;
    const seconds = pending.current;
    pending.current = 0;
    if (!useAuth.getState().token) { // a guest (only the portable copy counts guests): kept in this browser
      if (PORTABLE) addGuestTime(cur.current.activity, cur.current.scope, seconds);
      return;
    }
    api('/time/heartbeat', { body: { activity: cur.current.activity, scope: cur.current.scope, seconds } }).catch(() => {});
  };
  const commit = (n: number) => {
    if (n <= 0) return;
    pending.current += n;
    setSessionSeconds((s) => s + n);
    setTotalSeconds((s) => s + n);
    if (pending.current >= BEAT) send();
  };

  useEffect(() => {
    const mark = () => {
      lastActive.current = Date.now();
      commit(tentative.current); // the user is still here: the quiet seconds before this action were study time
      tentative.current = 0;
      setQuiet(0);
    };
    const evs = ['pointerdown', 'keydown', 'scroll', 'touchstart', 'mousemove', 'wheel'];
    evs.forEach((e) => window.addEventListener(e, mark, { passive: true }));
    return () => evs.forEach((e) => window.removeEventListener(e, mark));
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!token && !PORTABLE) { setState('off'); return; }
    const tick = setInterval(() => {
      const study = cur.current.activity !== 'other' && document.visibilityState === 'visible';
      if (!study || !counts.current) {
        setState(study ? 'stopped' : 'off');
        tentative.current = 0;
        setQuiet(0);
        return;
      }
      if (mediaPlaying()) { // listening: study time even without touching anything
        lastActive.current = Date.now();
        commit(tentative.current + 1);
        tentative.current = 0;
        setState('counting');
      } else if (Date.now() - lastActive.current < IDLE_AFTER) {
        tentative.current += 1; // counted when the user acts again (or at once, see mark)
        if (Date.now() - lastActive.current < 2000) { commit(tentative.current); tentative.current = 0; }
        setState('counting');
      } else {
        tentative.current = 0; // away for a minute: that minute is not study time
        setState('idle');
      }
      setQuiet(tentative.current);
    }, 1000);
    const onHide = () => document.visibilityState === 'hidden' && send();
    document.addEventListener('visibilitychange', onHide);
    return () => {
      send();
      clearInterval(tick);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  const setCurrent = (activity: Activity, scope: string) => {
    if (activity === cur.current.activity && scope === cur.current.scope) return;
    send(); // what was counted for the previous activity goes to it
    tentative.current = 0;
    setQuiet(0);
    setSessionSeconds(0);
    setCurrentState({ activity, scope });
  };

  return (
    <Ctx.Provider value={{ ...current, sessionSeconds: sessionSeconds + quiet, totalSeconds: totalSeconds + quiet, state, running, setRunning: (on) => { setRunning(on); lastActive.current = Date.now(); }, setCurrent }}>
      {children}
    </Ctx.Provider>
  );
}

/** Declare what the user is studying on this page. */
export function useActivity(activity: Activity, scope = '') {
  const ctx = useContext(Ctx);
  useEffect(() => {
    ctx.setCurrent(activity, scope);
    return () => ctx.setCurrent('other', '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activity, scope]);
  return ctx;
}

export const useTimer = () => useContext(Ctx);
