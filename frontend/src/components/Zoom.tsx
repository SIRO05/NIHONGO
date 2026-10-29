import { useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '@/i18n';
import { Icon } from '@/components/Icon';

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const dist = (p: Map<number, { x: number; y: number }>) => {
  const [a, b] = [...p.values()];
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
};

/** − 100% + controls. Steps of 25 %, 50…300 %. */
export function ZoomControls({ zoom, setZoom, onFull, min = 0.5, max = 3 }: { zoom: number; setZoom: (z: number) => void; onFull?: () => void; min?: number; max?: number }) {
  const t = useT();
  const step = (d: number) => setZoom(clamp(Math.round((zoom + d) * 4) / 4, min, max));
  return (
    <div className="zoom-controls" role="group" aria-label={t('unit.zoom')}>
      <button className="btn sm icon" onClick={() => step(-0.25)} disabled={zoom <= min} title={t('zoom.out')} aria-label={t('zoom.out')}>−</button>
      <button className="btn sm zoom-value" onClick={() => setZoom(1)} title={t('zoom.reset')}>{Math.round(zoom * 100)}%</button>
      <button className="btn sm icon" onClick={() => step(0.25)} disabled={zoom >= max} title={t('zoom.in')} aria-label={t('zoom.in')}>＋</button>
      {onFull && <button className="btn sm icon" onClick={onFull} title={t('zoom.full')} aria-label={t('zoom.full')}>⛶</button>}
    </div>
  );
}

/** Pinch (two fingers) and Ctrl + wheel / trackpad pinch on an element change `zoom`; one finger still scrolls. */
export function usePinchZoom(ref: RefObject<HTMLElement>, zoom: number, setZoom: (z: number) => void, min = 0.5, max = 3) {
  const z = useRef(zoom);
  z.current = zoom;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const pts = new Map<number, { x: number; y: number }>();
    let start = 0, startZoom = 1;
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) { start = dist(pts); startZoom = z.current; }
    };
    const move = (e: PointerEvent) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2 && start) setZoom(clamp(Math.round(startZoom * (dist(pts) / start) * 20) / 20, min, max));
    };
    const up = (e: PointerEvent) => { pts.delete(e.pointerId); if (pts.size < 2) start = 0; };
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom(clamp(Math.round(z.current * Math.exp(-e.deltaY * 0.01) * 20) / 20, min, max));
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); el.removeEventListener('wheel', wheel);
    };
  }, [ref, setZoom, min, max]);
}

/**
 * Full-screen picture viewer (book pages, review cards): pinch / wheel / ＋− to zoom up to 6×, drag to move,
 * double-tap to switch 1× ↔ 2.5×, ←/→ for the previous/next page, Esc to close.
 */
export function ImageViewer({ src, label, onClose, onPrev, onNext }: { src: string; label?: string; onClose: () => void; onPrev?: () => void; onNext?: () => void }) {
  const t = useT();
  const [s, setS] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({ dist: 0, scale: 1, x: 0, y: 0, px: 0, py: 0 });
  useEffect(() => { setS(1); setPos({ x: 0, y: 0 }); }, [src]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') onPrev?.();
      else if (e.key === 'ArrowRight') onNext?.();
      else if (e.key === '+' || e.key === '=') setS((x) => clamp(x * 1.25, 1, 6));
      else if (e.key === '-') setS((x) => clamp(x / 1.25, 1, 6));
    };
    document.addEventListener('keydown', key);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', key); document.body.style.overflow = overflow; };
  }, [onClose, onPrev, onNext]);
  useEffect(() => { if (s === 1) setPos({ x: 0, y: 0 }); }, [s]);

  const onDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    gesture.current = { dist: dist(pts.current), scale: s, x: pos.x, y: pos.y, px: e.clientX, py: e.clientY };
  };
  const onMove = (e: React.PointerEvent) => {
    if (!pts.current.has(e.pointerId)) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (pts.current.size === 2 && g.dist) setS(clamp(g.scale * (dist(pts.current) / g.dist), 1, 6));
    else if (pts.current.size === 1 && s > 1) setPos({ x: g.x + e.clientX - g.px, y: g.y + e.clientY - g.py });
  };
  const onUp = (e: React.PointerEvent) => {
    pts.current.delete(e.pointerId);
    const p = [...pts.current.values()][0];
    if (p) gesture.current = { dist: 0, scale: s, x: pos.x, y: pos.y, px: p.x, py: p.y };
  };

  return createPortal(
    <div className="viewer" role="dialog" aria-modal="true" aria-label={label}>
      <div className="viewer-bar">
        <span className="small">{label}</span>
        <div className="spacer" />
        {onPrev && <button className="btn sm" onClick={onPrev} aria-label="prev">←</button>}
        {onNext && <button className="btn sm" onClick={onNext} aria-label="next">→</button>}
        <ZoomControls zoom={s} setZoom={setS} min={1} max={6} />
        <button className="btn sm" onClick={onClose}><Icon n="close" /> {t('zoom.close')}</button>
      </div>
      <div className="viewer-stage" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
        onWheel={(e) => setS((x) => clamp(x * Math.exp(-e.deltaY * 0.0015), 1, 6))}
        onDoubleClick={() => setS((x) => (x > 1 ? 1 : 2.5))}>
        <img src={src} alt={label ?? ''} draggable={false}
          style={{ transform: `translate(${pos.x}px, ${pos.y}px) scale(${s})`, cursor: s > 1 ? 'grab' : 'zoom-in' }} />
      </div>
    </div>,
    document.body,
  );
}
