import { lazy, Suspense, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useT, type TKey } from '@/i18n';
import { api } from '@/lib/api';
import { revertTextFix, useWordFixes } from '@/lib/wordFixes';
import { playSound, type Sound } from '@/components/AudioButton';
import {
  listFlags, resolveFlag, revertFix, sentFlags, useAudioFixes, type AudioFlagRow,
} from '@/lib/audioFixes';
import { useAuth } from '@/store/auth';
import { Icon, IconText } from '@/components/Icon';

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
  const textFixes = useWordFixes((s) => s.rows);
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
    void useWordFixes.getState().load(true);
  };
  useEffect(reload, [user?.id, status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!user) return <div className="empty">{t('af.login')} <Link to="/login">{t('nav.login')}</Link></div>;
  const mine = fixes.filter((f) => f.mine);
  const mineText = textFixes.filter((f) => f.mine);
  return (
    <div className="stack" style={{ gap: 14 }}>
      <h1 style={{ margin: 0 }}><Icon n="wrench" /> {t('af.page')}</h1>
      <p className="muted" style={{ margin: 0 }}><IconText text={t('af.pageIntro')} /></p>
      <div className="tabs" style={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}>
        <button className={tab === 'review' ? 'active' : ''} onClick={() => setTab('review')}><Icon n="mail" /> {t('af.tabReview')}{flags?.length ? ` · ${flags.filter((f) => f.status === 'open').length}` : ''}</button>
        <button className={tab === 'mine' ? 'active' : ''} onClick={() => setTab('mine')}><Icon n="check" /> {t('af.tabMine')} · {mine.length + mineText.length}</button>
        <button className={tab === 'sent' ? 'active' : ''} onClick={() => setTab('sent')}><Icon n="flag" /> {t('af.tabSent')}</button>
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
              {f.field && f.field !== 'track' && (
                <span className="small" style={{ flexBasis: '100%' }}><Icon n="pencil" /> <b>{t(`wf.f.${f.field}` as TKey)}</b>: <span className="jp">«{f.proposed}»</span></span>
              )}
              {f.note && <span className="small" style={{ flexBasis: '100%' }}><Icon n="chat" /> {f.note}</span>}
              <div className="row" style={{ gap: 6, marginLeft: 'auto' }}>
                {f.field && f.field !== 'track' ? (
                  f.status === 'open' && <button className="btn sm primary" onClick={() => void api('/words/fixes', {
                    method: 'PUT', body: { target: f.target, field: f.field, value: f.proposed, scope: 'global', label: f.label, book_id: f.book_id, flag_id: f.id },
                  }).then(reload)}><Icon n="check" /> {t('af.acceptAll')}</button>
                ) : (
                  <>
                    <button className="btn sm" onClick={() => void playSound({ ...flagSound(f), fix: undefined })}><Icon n="play" /></button>
                    <button className="btn sm primary" onClick={() => setOpen(f)}><Icon n="wrench" /> {t('af.fixAll')}</button>
                  </>
                )}
                {f.status === 'open' && <button className="btn sm ghost" onClick={() => void resolveFlag(f.id, 'rejected').then(reload)}><Icon n="close" /> {t('af.reject')}</button>}
                {f.status !== 'open' && <button className="btn sm ghost" onClick={() => void resolveFlag(f.id, 'open').then(reload)}>↺ {t('af.reopen')}</button>}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'mine' && (
        <div className="stack" style={{ gap: 8 }}>
          <p className="small muted" style={{ margin: 0 }}>{t('af.mineHint')}</p>
          {mineText.map((f) => (
            <div key={`t${f.id}`} className="card row" style={{ gap: 10, padding: 10, flexWrap: 'wrap' }}>
              <span className="jp" style={{ fontSize: 18 }}>{f.label || f.target}</span>
              <span className="chip gray small">{t(f.scope === 'global' ? 'af.fixedAll' : 'af.fixedMine')}</span>
              <span className="small">{t(`wf.f.${f.field}` as TKey)}: <span className="jp">«{f.value}»</span></span>
              <button className="btn sm ghost" style={{ marginLeft: 'auto' }} onClick={() => void revertTextFix(f.id)}>↺ {t('af.revert')}</button>
            </div>
          ))}
          {!mine.length && !mineText.length ? <div className="empty">{t('af.noFixes')}</div> : mine.map((f) => (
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
              {f.note && <span className="small"><Icon n="chat" /> {f.note}</span>}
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
