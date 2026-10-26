import { useEffect, useRef, useState } from 'react';

/** The microphone: record a voice in the browser (MediaRecorder). stop() gives the recording. */
export function useRecorder() {
  const [state, setState] = useState<'idle' | 'recording' | 'denied'>('idle');
  const [seconds, setSeconds] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const parts = useRef<Blob[]>([]);
  const done = useRef<((b: Blob | null) => void) | null>(null);
  const timer = useRef<number>();
  const supported = typeof window !== 'undefined' && 'MediaRecorder' in window && !!navigator.mediaDevices?.getUserMedia;

  const release = () => {
    window.clearInterval(timer.current);
    rec.current?.stream.getTracks().forEach((t) => t.stop());
    rec.current = null;
  };
  useEffect(() => () => release(), []);

  const start = async () => {
    if (!supported || rec.current) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported?.(t));
      const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      parts.current = [];
      r.ondataavailable = (e) => { if (e.data.size) parts.current.push(e.data); };
      r.onstop = () => {
        const blob = parts.current.length ? new Blob(parts.current, { type: (r.mimeType || 'audio/webm').split(';')[0] }) : null;
        release();
        setState('idle');
        done.current?.(blob);
        done.current = null;
      };
      rec.current = r;
      r.start();
      setSeconds(0);
      timer.current = window.setInterval(() => setSeconds((s) => s + 1), 1000);
      setState('recording');
    } catch {
      setState('denied');
    }
  };
  const stop = () => new Promise<Blob | null>((resolve) => {
    if (!rec.current) return resolve(null);
    done.current = resolve;
    rec.current.stop();
  });
  return { supported, state, seconds, start, stop };
}
