import { lazy, Suspense, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '@/i18n';
import { playSound, type Sound } from '@/components/AudioButton';
import {
  listFlags, resolveFlag, revertFix, sentFlags, useAudioFixes, type AudioFlagRow,
} from '@/lib/audioFixes';
import { useAuth } from '@/store/auth';

const SoundFixDialog = lazy(() => import('@/components/SoundFixDialog'));

/** What a reported sound was, as a sound that can be played and corrected. */
const flagSound = (f: AudioFlagRow): Sound => ({
  ...(f.sound.startsWith('tts:') ? { text: f.sound.slice(4) } : { url: f.sound }),
  text: f.reading || f.label,
  fix: { key: f.target, label: f.label, reading: f.reading, book: f.book_id || undefined, clip: f.src ? { src: f.src, s: f.start, e: f.end } : undefined },
});

/**
 * «Исправление ресурсов»: the sounds reported with «⚑ Неверный звук» for review — the admin and the teachers see all of
 * them, the owner of an imported book those of its words; each is fixed for everyone or closed. Also every user's own
 * corrections (only in their account) with «вернуть исходный», and what they reported.
 */
export function ResourceFixesPage() {
  const t = useT();
  const user = useAuth((s) => s.user);
  const fixes = useAudioFixes((s) => s.rows);
  const [tab, setTab] = useState<'review' | 'mine' | 'sent'>('review');
  const [flags, setFlags] = useState<AudioFlagRow[] | null>(null);
  const [sent, setSent] = useState<AudioFlagRow[] | null>(null);
  const [status, setStatus] = useState<'open' | 'all'>('open');
  const [open, setOpen] = useState<AudioFlagRow | null>(null);
  const reload = () => {
    if (!user) return;
    listFlags(status).then(setFlags).catch(() => setFlags([]));
    sentFlags().then(setSent).catch(() => setSent([]));
    void useAudioFixes.getState().load();
  };
  useEffect(reload, [user?.id, status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!user) return <div className="empty">{t('af.login')} <Link to="/login">{t('nav.login')}</Link></div>;
  const mine = fixes.filter((f) => f.mine);
  return (
    <div className="stack" style={{ gap: 14 }}>
      <h1 style={{ margin: 0 }}>🛠 {t('af.page')}</h1>
      <p className="muted" style={{ margin: 0 }}>{t('af.pageIntro')}</p>
      <div className="tabs" style={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}>
        <button className={tab === 'review' ? 'active' : ''} onClick={() => setTab('review')}>📨 {t('af.tabReview')}{flags?.length ? ` · ${flags.filter((f) => f.status === 'open').length}` : ''}</button>
        <button className={tab === 'mine' ? 'active' : ''} onClick={() => setTab('mine')}>✓ {t('af.tabMine')} · {mine.length}</button>
        <button className={tab === 'sent' ? 'active' : ''} onClick={() => setTab('sent')}>⚑ {t('af.tabSent')}</button>
      </div>

      {tab === 'review' && (
        <div className="stack" style={{ gap: 8 }}>
          <label className="row small" style={{ gap: 6 }}>
            <input type="checkbox" checked={status === 'all'} onChange={(e) => setStatus(e.target.checked ? 'all' : 'open')} /> {t('af.showClosed')}
          </label>
          {!flags ? <div className="muted">…</div> : !flags.length ? <div className="empty">{t('af.noFlags')}</div> : flags.map((f) => (
            <div key={f.id} className="card row" style={{ gap: 10, padding: 10, flexWrap: 'wrap' }}>
              <span className="jp" style={{ fontSize: 18 }}>{f.label}</span>
              {f.reading && f.reading !== f.label && <span className="jp muted">{f.reading}</span>}
              <span className="chip gray small">{t(`af.st.${f.status}`)}</span>
              <span className="small muted">{f.user.name} · {new Date(f.created_at).toLocaleDateString()}{f.book_id ? ` · ${f.book_id}` : ''}</span>
              {f.note && <span className="small" style={{ flexBasis: '100%' }}>💬 {f.note}</span>}
              <div className="row" style={{ gap: 6, marginLeft: 'auto' }}>
                <button className="btn sm" onClick={() => void playSound({ ...flagSound(f), fix: undefined })}>▶</button>
                <button className="btn sm primary" onClick={() => setOpen(f)}>🛠 {t('af.fixAll')}</button>
                {f.status === 'open' && <button className="btn sm ghost" onClick={() => void resolveFlag(f.id, 'rejected').then(reload)}>✕ {t('af.reject')}</button>}
                {f.status !== 'open' && <button className="btn sm ghost" onClick={() => void resolveFlag(f.id, 'open').then(reload)}>↺ {t('af.reopen')}</button>}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'mine' && (
        <div className="stack" style={{ gap: 8 }}>
          <p className="small muted" style={{ margin: 0 }}>{t('af.mineHint')}</p>
          {!mine.length ? <div className="empty">{t('af.noFixes')}</div> : mine.map((f) => (
            <div key={f.id} className="card row" style={{ gap: 10, padding: 10, flexWrap: 'wrap' }}>
              <span className="jp" style={{ fontSize: 18 }}>{f.label || f.target}</span>
              <span className="chip gray small">{t(f.scope === 'global' ? 'af.fixedAll' : 'af.fixedMine')}</span>
              <span className="small muted">{f.kind === 'clip' ? `${f.src} ${f.start.toFixed(2)}–${f.end.toFixed(2)} s` : t('af.kindFile')}</span>
              <button className="btn sm ghost" style={{ marginLeft: 'auto' }} onClick={() => void revertFix(f.id)}>↺ {t('af.revert')}</button>
            </div>
          ))}
        </div>
      )}

      {tab === 'sent' && (
        <div className="stack" style={{ gap: 8 }}>
          {!sent ? <div className="muted">…</div> : !sent.length ? <div className="empty">{t('af.noSent')}</div> : sent.map((f) => (
            <div key={f.id} className="card row" style={{ gap: 10, padding: 10, flexWrap: 'wrap' }}>
              <span className="jp">{f.label}</span>
              <span className="chip gray small">{t(`af.st.${f.status}`)}</span>
              <span className="small muted">{new Date(f.created_at).toLocaleDateString()}</span>
              {f.note && <span className="small">💬 {f.note}</span>}
            </div>
          ))}
        </div>
      )}

      {open && (
        <Suspense fallback={null}>
          <SoundFixDialog sound={flagSound(open)} flag={open} onClose={() => { setOpen(null); reload(); }} />
        </Suspense>
      )}
    </div>
  );
}
