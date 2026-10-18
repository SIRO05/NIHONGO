import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/store/auth';

/**
 * Time controller. One provider sends heartbeats for whatever activity the current page declares
 * (useActivity). Time only counts while the tab is visible and the user interacted in the last 90 s.
 */
export type Activity = 'kanji_cards' | 'kanji_list' | 'quiz' | 'listening' | 'reading' | 'grammar' | 'other';

const BEAT = 15; // seconds between heartbeats
const IDLE_AFTER = 90_000;

interface TimerCtx {
  activity: Activity;
  scope: string;
  sessionSeconds: number; // counted in this browser session for the current activity+scope
  setCurrent: (a: Activity, scope: string) => void;
}

const Ctx = createContext<TimerCtx>({ activity: 'other', scope: '', sessionSeconds: 0, setCurrent: () => {} });

export function StudyTimerProvider({ children }: { children: ReactNode }) {
  const token = useAuth((s) => s.token);
  const [current, setCurrentState] = useState<{ activity: Activity; scope: string }>({ activity: 'other', scope: '' });
  const [sessionSeconds, setSessionSeconds] = useState(0);
  const lastActive = useRef(Date.now());
  const pending = useRef(0);
  const cur = useRef(current);
  cur.current = current;

  useEffect(() => {
    const mark = () => (lastActive.current = Date.now());
    const evs = ['pointerdown', 'keydown', 'scroll', 'touchstart', 'mousemove'];
    evs.forEach((e) => window.addEventListener(e, mark, { passive: true }));
    return () => evs.forEach((e) => window.removeEventListener(e, mark));
  }, []);

  useEffect(() => {
    if (!token) return;
    const send = () => {
      if (pending.current <= 0) return;
      const seconds = pending.current;
      pending.current = 0;
      api('/time/heartbeat', { body: { activity: cur.current.activity, scope: cur.current.scope, seconds } }).catch(() => {});
    };
    const tick = setInterval(() => {
      if (document.visibilityState === 'visible' && Date.now() - lastActive.current < IDLE_AFTER) {
        pending.current += 1;
        setSessionSeconds((s) => s + 1);
        if (pending.current >= BEAT) send();
      }
    }, 1000);
    const onHide = () => document.visibilityState === 'hidden' && send();
    document.addEventListener('visibilitychange', onHide);
    return () => {
      send();
      clearInterval(tick);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [token]);

  const setCurrent = (activity: Activity, scope: string) => {
    if (activity === cur.current.activity && scope === cur.current.scope) return;
    // flush what was counted for the previous activity before switching
    if (pending.current > 0 && token) {
      const seconds = pending.current;
      pending.current = 0;
      api('/time/heartbeat', { body: { ...cur.current, seconds } }).catch(() => {});
    }
    setSessionSeconds(0);
    setCurrentState({ activity, scope });
  };

  return <Ctx.Provider value={{ ...current, sessionSeconds, setCurrent }}>{children}</Ctx.Provider>;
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
