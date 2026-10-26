import { useRef, useState, type PointerEvent } from 'react';

/**
 * Swipe left / right on an element (finger, stylus or mouse drag — on every device). A short movement stays a tap
 * (the card still flips); a horizontal movement longer than `min` px is a swipe and its click is swallowed.
 * The element follows the finger a little (`dx`) so the user sees the swipe happen. Give it `touch-action: pan-y`
 * so the page still scrolls up and down.
 */
export function useSwipe(onLeft: () => void, onRight: () => void, min = 60) {
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const swiped = useRef(false);
  const [dx, setDx] = useState(0);

  const end = (e: PointerEvent) => {
    const s = start.current;
    start.current = null;
    setDx(0);
    if (!s || s.id !== e.pointerId) return;
    const x = e.clientX - s.x, y = e.clientY - s.y;
    if (Math.abs(x) >= min && Math.abs(x) > Math.abs(y) * 1.5) {
      swiped.current = true;
      setTimeout(() => { swiped.current = false; }, 50);
      (x < 0 ? onLeft : onRight)();
    }
  };

  return {
    dx,
    handlers: {
      onPointerDown: (e: PointerEvent) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if ((e.target as HTMLElement).closest('button, a, input, select, textarea, audio')) return;
        start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
      },
      onPointerMove: (e: PointerEvent) => {
        const s = start.current;
        if (!s || s.id !== e.pointerId) return;
        const x = e.clientX - s.x, y = e.clientY - s.y;
        if (Math.abs(x) > 8 && Math.abs(x) > Math.abs(y)) setDx(Math.max(-90, Math.min(90, x * 0.5)));
      },
      onPointerUp: end,
      onPointerCancel: () => { start.current = null; setDx(0); },
      // a swipe is not a tap: the card must not flip at the end of it
      onClickCapture: (e: { stopPropagation: () => void; preventDefault: () => void }) => {
        if (swiped.current) { e.stopPropagation(); e.preventDefault(); }
      },
    },
  };
}
