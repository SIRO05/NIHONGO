import { useEffect, useState } from 'react';
import { GuestHint } from '@/components/GuestHint';
import { LangControls } from '@/components/Layout';
import { useActivity } from '@/hooks/studyTimer';
import { useT } from '@/i18n';
import { api } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { useSettings, type Theme } from '@/store/settings';

interface GroupInfo { id: number; name: string; teacher: { name: string } }

export function ProfilePage() {
  const t = useT();
  const user = useAuth((s) => s.user);
  const updatePrefs = useAuth((s) => s.updatePrefs);
  const settings = useSettings();
  const [name, setName] = useState(user?.name ?? '');
  const [msg, setMsg] = useState('');
  const [groups, setGroups] = useState<GroupInfo[]>([]);
  const [code, setCode] = useState('');
  const [pw, setPw] = useState({ old_password: '', new_password: '' });
  useActivity('other');

  const loadGroups = () => api<GroupInfo[]>('/groups/mine').then(setGroups).catch(() => {});
  useEffect(() => { if (user) void loadGroups(); }, [user]);

  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(''), 2500); };
  const err = (e: unknown) => flash((e as Error).message);

  return (
    <div className="stack" style={{ maxWidth: 760, gap: 20 }}>
      <h1>{t('profile.title')}</h1>
      {msg && <div className="notice">{msg}</div>}
      <div className="card stack">
        <h3>{t('settings.uiLang')} / {t('settings.transLang')}</h3>
        <LangControls />
        <p className="small muted" style={{ margin: 0 }}>{t('settings.transHint')}</p>
        <label className="field">{t('settings.theme')}
          <select className="select" value={settings.theme} onChange={(e) => settings.set({ theme: e.target.value as Theme })}>
            {(['system', 'light', 'dark'] as Theme[]).map((th) => <option key={th} value={th}>{t(`settings.theme.${th}`)}</option>)}
          </select>
        </label>
        <label className="field">{t('settings.cardFront')}
          <select className="select" value={settings.cardFront} onChange={(e) => settings.set({ cardFront: e.target.value as 'word' | 'translation' })}>
            <option value="word">{t('settings.cardFront.word')}</option>
            <option value="translation">{t('settings.cardFront.translation')}</option>
          </select>
        </label>
        <label className="row small" style={{ cursor: 'pointer' }}>
          <input type="checkbox" checked={settings.autoplay} onChange={(e) => settings.set({ autoplay: e.target.checked })} />
          {t('settings.autoplay')}
        </label>
      </div>

      {!user ? <GuestHint /> : (
        <>
          <form className="card stack" onSubmit={(e) => { e.preventDefault(); updatePrefs({ name }).then(() => flash(t('profile.saved')), err); }}>
            <div className="row"><h3>{user.email}</h3><div className="spacer" /><span className="chip">{t(`role.${user.role}`)}</span></div>
            <label className="field">{t('auth.name')}<input className="input" value={name} onChange={(e) => setName(e.target.value)} required /></label>
            <div><button className="btn primary">{t('profile.save')}</button></div>
          </form>

          <div className="card stack">
            <h3>{t('profile.groups')}</h3>
            {groups.map((g) => (
              <div key={g.id} className="row">
                <b>{g.name}</b><span className="muted small">{g.teacher.name}</span><div className="spacer" />
                <button className="btn sm danger" onClick={() => api(`/groups/${g.id}/leave`, { method: 'POST' }).then(loadGroups, err)}>{t('profile.leave')}</button>
              </div>
            ))}
            <form className="row" onSubmit={(e) => { e.preventDefault(); api('/groups/join', { body: { code } }).then(() => { setCode(''); void loadGroups(); }, err); }}>
              <input className="input" style={{ flex: 1, minWidth: 180, textTransform: 'uppercase' }} placeholder={t('profile.code')} value={code} onChange={(e) => setCode(e.target.value)} required />
              <button className="btn">{t('profile.joinBtn')}</button>
            </form>
          </div>

          <form className="card stack" onSubmit={(e) => {
            e.preventDefault();
            api('/auth/change-password', { body: pw }).then(() => { setPw({ old_password: '', new_password: '' }); flash(t('profile.saved')); }, err);
          }}>
            <h3>{t('profile.password')}</h3>
            <label className="field">{t('profile.oldPassword')}<input className="input" type="password" value={pw.old_password} onChange={(e) => setPw({ ...pw, old_password: e.target.value })} required autoComplete="current-password" /></label>
            <label className="field">{t('profile.newPassword')}<input className="input" type="password" minLength={6} value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} required autoComplete="new-password" /></label>
            <div><button className="btn">{t('profile.save')}</button></div>
          </form>
        </>
      )}
    </div>
  );
}
