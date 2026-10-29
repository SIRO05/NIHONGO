import { createPortal } from 'react-dom';
import { lazy, Suspense, useEffect, useRef, useState, type PointerEvent } from 'react';
import { Link } from 'react-router-dom';
import { useT, type TKey } from '@/i18n';
import { api, ApiError } from '@/lib/api';
import { exampleSound, wordSound } from '@/lib/content';
import type { Word } from '@/lib/types';
import {
  deletePicture, fixedWord, revertTextFix, savePicture, saveTextFix, TEXT_FIELDS, useWordFixes, wordTarget, type TextField,
} from '@/lib/wordFixes';
import { useAuth } from '@/store/auth';
import type { Sound } from './AudioButton';
import { Icon } from '@/components/Icon';

const SoundFixDialog = lazy(() => import('./SoundFixDialog'));

const value = (w: Word, f: TextField): string => {
  const [a, b] = f.split('.') as [string, string | undefined];
  if (!b) return (w as unknown as Record<string, string>)[a] ?? '';
  return ((a === 'tr' ? w.tr : w.ex) as Record<string, string | undefined>)[b] ?? '';
};

/**
 * «⚑ Ошибка в карточке»: whatever the user noticed — the word, its reading, a translation, the example or its
 * translation, a sound — is sent for review (the admin / teachers / the book's owner fix it for everyone) or fixed by
 * the user for themselves (only in their account). Also a picture of the meaning: a photo or a drawing of their own.
 */
export default function WordFixDialog({ word: given, onClose, start = 'text' }: { word: Word; onClose: () => void; start?: 'text' | 'sound' | 'picture' }) {
  const t = useT();
  const user = useAuth((s) => s.user);
  const base = given.orig ?? given; // the card as the site has it, before any correction
  // …and as this user sees it now (the corrections saved here show at once)
  const allFixes = useWordFixes((s) => s.byTarget);
  const allPictures = useWordFixes((s) => s.pictures);
  const word = fixedWord(base, allFixes, allPictures);
  const fixes = useWordFixes((s) => s.byTarget.get(wordTarget(word)));
  const picture = useWordFixes((s) => s.pictures.get(wordTarget(word)));
  const [tab, setTab] = useState(start);
  const [draft, setDraft] = useState<Partial<Record<TextField, string>>>({});
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [sound, setSound] = useState<Sound | null>(null);
  const canAll = !!user && (user.role === 'admin' || user.role === 'teacher' || !!word.fix?.own);
  const fields = TEXT_FIELDS.filter((f) => !f.startsWith('ex.') || base.ex.ja || f === 'ex.ja');

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text: ok });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof ApiError && e.status ? e.message : t('af.error') });
    } finally {
      setBusy(false);
    }
  };
  const changed = (Object.entries(draft) as [TextField, string][]).filter(([f, v]) => v.trim() !== value(word, f).trim());
  const saveAll = (scope: 'user' | 'global') => run(async () => {
    for (const [f, v] of changed) await saveTextFix(word, f, v, scope);
    setDraft({});
  }, t(scope === 'global' ? 'af.savedAll' : 'wf.savedMine'));
  const sendAll = () => run(async () => {
    const fx = { key: wordTarget(word), label: base.word, reading: base.reading, book: word.fix?.book };
    for (const [f, v] of changed) await sendFlagText(fx, f, v, note);
    setDraft({});
    setNote('');
  }, t('af.sent'));

  // on top of the page (a lesson's bottom sheet is transformed: «fixed» inside it would be clipped)
  return createPortal((
    <div className="modal-back" onClick={onClose}>
      <div className="modal stack" style={{ gap: 10, width: 'min(640px, 100%)' }} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <b><Icon n="flag" /> {t('wf.title')} — <span className="jp">{base.word}</span></b>
          <button className="btn sm ghost icon" onClick={onClose} aria-label={t('common.close')}><Icon n="close" /></button>
        </div>
        <div className="tabs" style={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}>
          {(['text', 'sound', 'picture'] as const).map((k) => (
            <button key={k} className={tab === k ? 'active' : ''} onClick={() => { setTab(k); setMsg(null); }}>{t(`wf.tab.${k}` as TKey)}</button>
          ))}
        </div>
        {!user && <p className="small" style={{ margin: 0 }}>{t('af.login')} <Link to="/login" onClick={onClose}>{t('nav.login')}</Link></p>}

        {tab === 'text' && (
          <div className="stack" style={{ gap: 8 }}>
            <p className="small muted" style={{ margin: 0 }}>{t('wf.textHint')}</p>
            {fields.map((f) => {
              const fix = fixes?.get(f);
              const cur = draft[f] ?? value(word, f);
              const long = f.startsWith('ex.') || f.startsWith('tr.');
              return (
                <label key={f} className="stack" style={{ gap: 2 }}>
                  <span className="small row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    <b>{t(`wf.f.${f}` as TKey)}</b>
                    {fix && <span className="chip gray small"><Icon n="check" /> {t(fix.scope === 'global' ? 'af.fixedAll' : 'af.fixedMine')}</span>}
                    {fix && (fix.mine || user?.role === 'admin' || user?.role === 'teacher') && (
                      <button type="button" className="btn sm ghost" disabled={busy} onClick={() => run(() => revertTextFix(fix.id), t('af.reverted'))}>↺ {t('af.revert')}</button>
                    )}
                    {fix && value(base, f) && <span className="muted">({t('wf.was')}: {value(base, f)})</span>}
                  </span>
                  {long
                    ? <textarea className={`input ${f.includes('ja') || f.includes('kana') ? 'jp' : ''}`} rows={f.startsWith('ex.') ? 2 : 1} value={cur} disabled={!user} onChange={(e) => setDraft((d) => ({ ...d, [f]: e.target.value }))} />
                    : <input className="input jp" value={cur} disabled={!user} onChange={(e) => setDraft((d) => ({ ...d, [f]: e.target.value }))} />}
                </label>
              );
            })}
            {user && changed.length > 0 && (
              <div className="card stack" style={{ gap: 6, padding: 8 }}>
                <span className="small">{t('wf.changed', { n: changed.length })}</span>
                <textarea className="input" rows={1} maxLength={500} value={note} placeholder={t('af.notePh')} onChange={(e) => setNote(e.target.value)} />
                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  <button className="btn sm primary" disabled={busy} onClick={() => saveAll('user')}><Icon n="check" /> {t('wf.saveMine')}</button>
                  <button className="btn sm" disabled={busy} onClick={sendAll}><Icon n="mail" /> {t('af.toReview')}</button>
                  {canAll && <button className="btn sm" disabled={busy} onClick={() => saveAll('global')}><Icon n="check" /> {t('af.scopeAll')}</button>}
                </div>
                <span className="small muted"><Icon n="alert" /> {t('af.selfHint')}</span>
              </div>
            )}
          </div>
        )}

        {tab === 'sound' && (
          <div className="stack" style={{ gap: 8 }}>
            <p className="small muted" style={{ margin: 0 }}>{t('wf.soundHint')}</p>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <button className="btn" onClick={() => setSound(wordSound(word))}><Icon n="flag" /> {t('wf.soundWord')}</button>
              {word.ex.ja && <button className="btn" onClick={() => setSound(exampleSound(word))}><Icon n="flag" /> {t('wf.soundExample')}</button>}
            </div>
          </div>
        )}

        {tab === 'picture' && (
          <div className="stack" style={{ gap: 8 }}>
            <p className="small muted" style={{ margin: 0 }}>{t('wf.pictureHint')}</p>
            {picture && (
              <div className="row" style={{ gap: 8, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                <img src={picture.url} alt={base.word} style={{ maxWidth: 220, maxHeight: 180, borderRadius: 8, border: '1px solid var(--border)' }} />
                <button className="btn sm danger" disabled={busy} onClick={() => { if (window.confirm(t('wf.pictureDeleteAsk'))) void run(() => deletePicture(picture.id), t('wf.pictureDeleted')); }}><Icon n="trash" /> {t('rec.delete')}</button>
              </div>
            )}
            {user && (
              <>
                <label className="btn" style={{ cursor: 'pointer', alignSelf: 'flex-start' }}><Icon n="image" /> {t('wf.pictureUpload')}
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void run(async () => savePicture(word, await shrink(f)), t('wf.pictureSaved'));
                  }} />
                </label>
                <DrawPad busy={busy} onSave={(b) => run(() => savePicture(word, b), t('wf.pictureSaved'))} />
              </>
            )}
          </div>
        )}
        {msg && <p className={`small ${msg.ok ? 'good' : 'bad'}`} style={{ margin: 0 }}>{msg.text}</p>}
      </div>
      {sound && <Suspense fallback={null}><SoundFixDialog sound={sound} onClose={() => setSound(null)} /></Suspense>}
    </div>
  ), document.body);
}

/** A text error for review: the field and the value the user proposes. */
async function sendFlagText(fx: { key: string; label: string; reading?: string; book?: string }, field: TextField, proposed: string, note: string) {
  return api('/audio/flags', { body: { target: fx.key, book_id: fx.book ?? '', label: fx.label, reading: fx.reading ?? '', field, proposed, note } });
}

/** A photo made smaller (at most 900 px) before it is kept: phones take 4000-px pictures. */
async function shrink(file: File): Promise<Blob> {
  if (file.type === 'image/gif') return file;
  const img = await createImageBitmap(file).catch(() => null);
  if (!img) return file;
  const k = Math.min(1, 900 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob((b) => res(b ?? file), 'image/webp', 0.85));
}

const COLORS = ['#1f2937', '#e03131', '#1971c2', '#2f9e44', '#f08c00', '#9c36b5'];

/** Draw the meaning with a finger, a stylus or the mouse. */
function DrawPad({ busy, onSave }: { busy: boolean; onSave: (b: Blob) => void }) {
  const t = useT();
  const ref = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(5);
  const [empty, setEmpty] = useState(true);
  useEffect(() => {
    const c = ref.current!;
    c.width = 480;
    c.height = 320;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
  }, []);
  const at = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 480, y: ((e.clientY - r.top) / r.height) * 320 };
  };
  const line = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const g = ref.current!.getContext('2d')!;
    g.strokeStyle = color;
    g.lineWidth = size;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
    g.stroke();
  };
  const clear = () => {
    const g = ref.current!.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 480, 320);
    setEmpty(true);
  };
  return (
    <div className="stack" style={{ gap: 6 }}>
      <b className="small"><Icon n="pencil" /> {t('wf.draw')}</b>
      <canvas ref={ref} style={{ width: '100%', maxWidth: 480, aspectRatio: '3 / 2', border: '1px solid var(--border)', borderRadius: 8, touchAction: 'none', background: '#fff' }}
        onPointerDown={(e) => { try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* a stylus already gone */ } last.current = at(e); line(last.current, last.current); setEmpty(false); }}
        onPointerMove={(e) => { if (!last.current) return; const p = at(e); line(last.current, p); last.current = p; }}
        onPointerUp={() => { last.current = null; }} />
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        {COLORS.map((c) => (
          <button key={c} type="button" aria-label={c} onClick={() => setColor(c)}
            style={{ width: 24, height: 24, borderRadius: 12, background: c, border: color === c ? '3px solid var(--accent)' : '1px solid var(--border)', cursor: 'pointer' }} />
        ))}
        <input type="range" min={2} max={18} value={size} onChange={(e) => setSize(+e.target.value)} aria-label={t('wf.brush')} style={{ width: 90 }} />
        <button type="button" className="btn sm ghost" onClick={clear}>↺ {t('wf.clear')}</button>
        <button type="button" className="btn sm primary" disabled={busy || empty} onClick={() => ref.current!.toBlob((b) => b && onSave(b), 'image/png')}><Icon n="check" /> {t('wf.saveDrawing')}</button>
      </div>
    </div>
  );
}
