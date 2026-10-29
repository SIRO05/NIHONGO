import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '@/i18n';
import { ApiError } from '@/lib/api';
import { useAudioFixes } from '@/lib/audioFixes';
import {
  audioSrc, deleteAudio, listAudio, renameAudio, shareAudio, uploadAudio, type UserAudio,
} from '@/lib/userAudio';
import { useRecorder } from '@/hooks/useRecorder';
import { useAuth } from '@/store/auth';
import { Icon, IconText } from '@/components/Icon';

/**
 * «Мои записи»: the user's own recordings, kept in the account on the server — uploaded files and voices recorded
 * here (also those made for a corrected sound or an own kanji card). Played, renamed, sent to a messenger (the phone's
 * share sheet; on a computer the file is saved to be sent from there) and deleted — after a confirmation, for good:
 * the file, and the corrections that played it.
 */
export function RecordingsPage() {
  const t = useT();
  const user = useAuth((s) => s.user);
  const [rows, setRows] = useState<UserAudio[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<UserAudio | null>(null);
  const [editing, setEditing] = useState<{ id: number; label: string } | null>(null);
  const rec = useRecorder();
  const reload = () => { if (user) listAudio().then(setRows).catch(() => setRows([])); };
  useEffect(reload, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!user) return <div className="empty">{t('rec.login')} <Link to="/login">{t('nav.login')}</Link></div>;
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof ApiError && e.status ? e.message : t('af.error') });
    } finally {
      setBusy(false);
    }
  };
  const add = (blob: Blob, label: string) => run(async () => {
    const a = await uploadAudio(blob, label);
    setRows((r) => [a, ...(r ?? [])]);
    setMsg({ ok: true, text: t('rec.added') });
  });
  const used = (rows ?? []).reduce((s, a) => s + a.size, 0);

  return (
    <div className="stack" style={{ gap: 14 }}>
      <h1 style={{ margin: 0 }}><Icon n="mic" /> {t('rec.title')}</h1>
      <p className="muted" style={{ margin: 0 }}>{t('rec.intro')}</p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <label className="btn" style={{ cursor: 'pointer' }}>⬆ {t('af.upload')}
          <input type="file" accept="audio/*" hidden multiple onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            void (async () => { for (const f of files) await add(f, f.name.replace(/\.[^.]+$/, '')); })();
          }} />
        </label>
        {rec.supported && (rec.state === 'recording'
          ? <button className="btn danger" onClick={() => void rec.stop().then((b) => b && add(b, `🎙 ${new Date().toLocaleString()}`))}><Icon n="stop" /> {t('af.stop')} {rec.seconds}s</button>
          : <button className="btn" disabled={busy} onClick={() => void rec.start()}><Icon n="mic" /> {t('af.record')}</button>)}
        <span className="small muted">{t('rec.used', { mb: (used / 2 ** 20).toFixed(1) })}</span>
      </div>
      {rec.state === 'denied' && <span className="small bad">{t('af.micDenied')}</span>}
      {msg && <p className={`small ${msg.ok ? 'good' : 'bad'}`} style={{ margin: 0 }}>{msg.text}</p>}

      {!rows ? <div className="muted">…</div> : !rows.length ? <div className="empty">{t('rec.none')}</div> : rows.map((a) => (
        <div key={a.id} className="card stack" style={{ gap: 6, padding: 10 }}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {editing?.id === a.id ? (
              <form className="row" style={{ gap: 6, flex: 1 }} onSubmit={(e) => {
                e.preventDefault();
                void run(async () => { const n = await renameAudio(a.id, editing.label); setRows((r) => r!.map((x) => (x.id === a.id ? n : x))); setEditing(null); });
              }}>
                <input className="input" autoFocus value={editing.label} maxLength={200} onChange={(e) => setEditing({ id: a.id, label: e.target.value })} style={{ flex: 1 }} />
                <button className="btn sm primary"><Icon n="check" /></button>
                <button type="button" className="btn sm ghost" onClick={() => setEditing(null)}><Icon n="close" /></button>
              </form>
            ) : (
              <>
                <b style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{a.label ? <IconText text={a.label} /> : `#${a.id}`}</b>
                <button className="btn sm ghost icon" title={t('rec.rename')} aria-label={t('rec.rename')} onClick={() => setEditing({ id: a.id, label: a.label })}><Icon n="pencil" /></button>
              </>
            )}
          </div>
          <audio controls preload="none" src={audioSrc(a)} style={{ width: '100%' }} />
          <div className="row small" style={{ gap: 8, flexWrap: 'wrap' }}>
            <span className="muted">{new Date(a.created_at).toLocaleString()} · {(a.size / 1024).toFixed(0)} KB</span>
            <button className="btn sm" style={{ marginLeft: 'auto' }} disabled={busy} onClick={() => void run(async () => {
              const how = await shareAudio(a);
              if (how !== 'cancelled') setMsg({ ok: true, text: t(how === 'shared' ? 'rec.shared' : 'rec.saved') });
            })}><Icon n="upload" /> {t('rec.share')}</button>
            <button className="btn sm danger" disabled={busy} onClick={() => setConfirm(a)}><Icon n="trash" /> {t('rec.delete')}</button>
          </div>
        </div>
      ))}

      {confirm && (
        <div className="modal-back" onClick={() => setConfirm(null)}>
          <div className="modal stack" style={{ gap: 10, width: 'min(420px, 100%)' }} onClick={(e) => e.stopPropagation()} role="alertdialog" aria-modal>
            <b><Icon n="trash" /> {t('rec.confirmTitle')}</b>
            <p style={{ margin: 0 }}>«{confirm.label || `#${confirm.id}`}» — {t('rec.confirmText')}</p>
            <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
              <button className="btn" onClick={() => setConfirm(null)}>{t('rec.cancel')}</button>
              <button className="btn danger" disabled={busy} onClick={() => {
                const a = confirm;
                setConfirm(null);
                void run(async () => {
                  const r = await deleteAudio(a.id);
                  setRows((x) => x!.filter((y) => y.id !== a.id));
                  if (r.fixes_removed) void useAudioFixes.getState().load();
                  setMsg({ ok: true, text: t('rec.deleted', { n: r.fixes_removed }) });
                });
              }}><Icon n="trash" /> {t('rec.deleteForGood')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
