import { useEffect, useRef, useState } from 'react';
import { audioUrl } from '@/lib/content';

let current: HTMLAudioElement | null = null;

/** Play one clip; starting a new clip stops the previous one. */
export function playAudio(path: string): HTMLAudioElement {
  current?.pause();
  const a = new Audio(audioUrl(path));
  current = a;
  void a.play().catch(() => {});
  return a;
}

export function AudioButton({ path, label, onClickCapture }: { path: string; label: string; onClickCapture?: () => void }) {
  const [playing, setPlaying] = useState(false);
  const ref = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => ref.current?.pause(), []);
  return (
    <button
      type="button"
      className={`audio-btn ${playing ? 'playing' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        onClickCapture?.();
        const a = playAudio(path);
        ref.current = a;
        setPlaying(true);
        const stop = () => setPlaying(false);
        a.onended = stop;
        a.onpause = stop;
        a.onerror = stop;
      }}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <path d="M3 10v4h4l5 4V6L7 10H3zm13.5 2A4.5 4.5 0 0 0 14 8v8a4.47 4.47 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z" />
      </svg>
      {label}
    </button>
  );
}
