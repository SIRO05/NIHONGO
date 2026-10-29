import { useEffect, useState } from 'react';
import { TimeReport } from '@/components/TimeReport';
import { useActivity } from '@/hooks/studyTimer';
import { Link } from 'react-router-dom';
import { useT, type TKey } from '@/i18n';
import { loadHidden, useLibrary, type BookSummary } from '@/lib/books';
import { deleteImport, myImports } from '@/lib/imports';
import { api } from '@/lib/api';
import { formatDuration } from '@/lib/format';
import type { Overview, Role, User } from '@/lib/types';
import { useAuth } from '@/store/auth';
import { Icon } from '@/components/Icon';

interface SiteStats { users: number; roles: Record<string, number>; active_7d: number; total_time: number; by_activity: Record<string, number>; groups: number; quizzes: number }
type AdminUser = User & { time_total: number };

export function AdminPage() {
  const t = useT();
  const me = useAuth((s) => s.user);
  const [stats, setStats] = useState<SiteStats | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [search, setSearch] = useState('');
  const [detail, setDetail] = useState<(Overview & { name: string }) | null>(null);
  const [error, setError] = useState('');
  const [view, setView] = useState<'users' | 'books'>('users');
  useActivity('other');
  const units = { h: t('time.h'), m: t('time.m'), s: t('time.s') };

  const loadUsers = () => api<AdminUser[]>(`/admin/users?search=${encodeURIComponent(search)}`).then(setUsers).catch((e) => setError(e.message));
  useEffect(() => { api<SiteStats>('/admin/stats').then(setStats).catch((e) => setError(e.message)); }, []);
  useEffect(() => { const id = setTimeout(loadUsers, 250); return () => clearTimeout(id); }, [search]); // eslint-disable-line react-hooks/exhaustive-deps

  const patch = (u: AdminUser, body: Partial<{ role: Role; is_active: boolean }>) =>
    api(`/admin/users/${u.id}`, { method: 'PATCH', body }).then(loadUsers, (e) => setError(e.message));

  return (
    <div className="stack" style={{ gap: 20 }}>
      <h1>{t('admin.title')}</h1>
      <div className="tabs" style={{ alignSelf: 'flex-start' }}>
        <button className={view === 'users' ? 'active' : ''} onClick={() => setView('users')}><Icon n="users" /> {t('admin.tabUsers')}</button>
        <button className={view === 'books' ? 'active' : ''} onClick={() => setView('books')}><Icon n="library" /> {t('admin.tabBooks')}</button>
      </div>
      {error && <div className="error-text">{error}</div>}
      {view === 'books' ? <AdminBooks /> : <>
      {stats && (
        <div className="grid cols-4">
          <div className="card stat"><span>{t('admin.users')}</span><b>{stats.users}</b>
            <span>{Object.entries(stats.roles).map(([r, n]) => `${t(`role.${r}` as never)}: ${n}`).join(' · ')}</span></div>
          <div className="card stat"><span>{t('admin.active7')}</span><b>{stats.active_7d}</b></div>
          <div className="card stat"><span>{t('stats.total')}</span><b>{formatDuration(stats.total_time, units)}</b></div>
          <div className="card stat"><span>{t('admin.groups')} · {t('stats.quizzes')}</span><b>{stats.groups} · {stats.quizzes}</b></div>
        </div>
      )}
      <div className="card stack" style={{ padding: 0 }}>
        <div style={{ padding: 16 }}><input className="input" placeholder={t('admin.search')} value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead><tr><th>{t('auth.name')}</th><th>{t('profile.role')}</th><th>{t('stats.total')}</th><th /></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} style={{ opacity: u.is_active ? 1 : 0.55 }}>
                  <td><b>{u.name}</b> {!u.is_active && <span className="chip bad">{t('admin.blocked')}</span>}<div className="small muted">{u.email}</div></td>
                  <td>
                    <select className="select inline" value={u.role} disabled={u.id === me?.id} onChange={(e) => patch(u, { role: e.target.value as Role })}>
                      {(['student', 'teacher', 'admin'] as Role[]).map((r) => <option key={r} value={r}>{t(`role.${r}`)}</option>)}
                    </select>
                  </td>
                  <td>{formatDuration(u.time_total, units)}</td>
                  <td className="row" style={{ justifyContent: 'flex-end' }}>
                    <button className="btn sm" onClick={() => api<Overview & { name: string }>(`/admin/users/${u.id}`).then(setDetail)}>{t('teacher.details')}</button>
                    {u.id !== me?.id && <>
                      <button className="btn sm" onClick={() => patch(u, { is_active: !u.is_active })}>{u.is_active ? t('admin.block') : t('admin.unblock')}</button>
                      <button className="btn sm ghost danger" onClick={() => { if (confirm(t('admin.confirmDelete'))) api(`/admin/users/${u.id}`, { method: 'DELETE' }).then(loadUsers); }}>{t('admin.delete')}</button>
                    </>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {detail && (
        <div className="stack">
          <div className="row"><h2>{detail.name}</h2><div className="spacer" /><button className="btn sm" onClick={() => setDetail(null)}>{t('common.close')}</button></div>
          <TimeReport data={detail} />
        </div>
      )}
      </>}
    </div>
  );
}

/** Textbooks: hide/show books in the student library and how to add a new one. */
function AdminBooks() {
  const t = useT();
  const lib = useLibrary();
  const [hidden, setHidden] = useState<string[] | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { loadHidden().then(setHidden); }, []);
  const toggle = (id: string) => {
    if (!hidden) return;
    const next = hidden.includes(id) ? hidden.filter((x) => x !== id) : [...hidden, id];
    api<string[]>('/admin/library/hidden', { method: 'PUT', body: next })
      .then((h) => { setHidden(h); setMsg(t('admin.saved')); }, (e) => setMsg(e.message));
  };
  const steps = ['admin.add1', 'admin.add2', 'admin.add3', 'admin.add4', 'admin.add5'] as const;
  const [imports, setImports] = useState<BookSummary[] | null>(null);
  const loadImports = () => myImports(true).then(setImports, () => setImports([]));
  useEffect(() => { void loadImports(); }, []);
  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="card stack" style={{ padding: 0 }}>
        <div className="row" style={{ padding: '16px 16px 0' }}>
          <p className="small muted" style={{ margin: 0 }}>{t('admin.booksHint')}</p>
          <div className="spacer" />{msg && <span className="chip good">{msg}</span>}
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead><tr><th>{t('admin.book')}</th><th>JLPT</th><th>{t('admin.section')}</th><th>{t('admin.content')}</th><th>{t('admin.visible')}</th></tr></thead>
            <tbody>
              {(lib.data ?? []).map((b) => {
                const off = hidden?.includes(b.id);
                return (
                  <tr key={b.id} style={{ opacity: off ? 0.55 : 1 }}>
                    <td><Link to={`/book/${b.id}`} className="jp"><b>{b.title}</b></Link><div className="small muted">{b.id} · {b.publisher}</div></td>
                    <td>{b.level}</td>
                    <td>{t(`cat.${b.category ?? 'exam'}` as TKey)}</td>
                    <td className="small">{t('lib.units', { n: b.units })}{b.tracks ? ` · ${t('lib.tracks', { n: b.tracks })}` : ''}</td>
                    <td><label className="row small" style={{ gap: 6 }}>
                      <input type="checkbox" checked={!off} disabled={!hidden} onChange={() => toggle(b.id)} />
                      {off ? t('lib.hidden') : t('admin.shown')}</label></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card stack" style={{ padding: 0 }}>
        <div className="row" style={{ padding: '16px 16px 0' }}>
          <div className="stack" style={{ gap: 4 }}>
            <h3><Icon n="download" /> {t('admin.imported')}</h3>
            <p className="small muted" style={{ margin: 0 }}>{t('admin.importedHint')}</p>
          </div>
          <div className="spacer" />
          <Link to="/import" className="btn primary sm"><Icon n="download" /> {t('imp.import')}</Link>
        </div>
        {imports && imports.length === 0 ? <p className="small muted" style={{ padding: '0 16px 8px' }}>{t('admin.noImports')}</p> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="table">
              <thead><tr><th>{t('admin.book')}</th><th>{t('admin.owner')}</th><th>{t('admin.size')}</th><th /></tr></thead>
              <tbody>
                {(imports ?? []).map((b) => (
                  <tr key={b.id}>
                    <td><Link to={`/book/${b.id}`} className="jp"><b>{b.title || b.id}</b></Link>
                      <div className="small muted">{b.level} · {t(`cat.${b.category ?? 'exam'}` as TKey)} · {b.status === 'ready' ? t('lib.units', { n: b.units }) : 'draft'}{b.share === 'class' ? ' · 🎓' : ''}</div></td>
                    <td className="small">{b.owner?.name}</td>
                    <td className="small">{b.sizeMb} MB</td>
                    <td><button className="btn sm ghost danger" onClick={() => { if (confirm(t('imp.confirmDelete'))) deleteImport(b.id).then(loadImports); }}>{t('admin.delete')}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <details className="card stack" style={{ gap: 10 }}>
        <summary><b><Icon n="plus" /> {t('admin.addTitle')}</b></summary>
        <ol className="stack" style={{ gap: 8, margin: 0, paddingLeft: 20 }}>
          {steps.map((k) => <li key={k}>{t(k)}</li>)}
        </ol>
        <pre className="code">{'backend/.venv/bin/python tools/books/build_books.py --only <book-id>'}</pre>
        <p className="small muted" style={{ margin: 0 }}>{t('admin.addNote')}</p>
      </details>
    </div>
  );
}
