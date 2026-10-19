import { useEffect, useState } from 'react';
import { TimeReport } from '@/components/TimeReport';
import { useActivity } from '@/hooks/studyTimer';
import { useT } from '@/i18n';
import { api } from '@/lib/api';
import { useLevels } from '@/lib/content';
import { formatDuration } from '@/lib/format';
import type { Overview } from '@/lib/types';

interface Group { id: number; name: string; invite_code: string; members: number }
interface Student {
  id: number; name: string; email: string; time_total: number; time_today: number;
  by_activity: Record<string, number>; progress: Record<string, { known: number; learning: number }>;
  quiz: { quizzes: number; questions: number; correct: number };
}

export function TeacherPage() {
  const t = useT();
  const [groups, setGroups] = useState<Group[]>([]);
  const [active, setActive] = useState<number | null>(null);
  const [students, setStudents] = useState<Student[]>([]);
  const [detail, setDetail] = useState<(Overview & { name: string }) | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const levelIds = useLevels().data?.map((l) => l.id) ?? ['N3', 'N2'];
  useActivity('other');

  const units = { h: t('time.h'), m: t('time.m'), s: t('time.s') };
  const load = () => api<Group[]>('/groups/teaching').then((g) => { setGroups(g); if (active === null && g[0]) setActive(g[0].id); }).catch((e) => setError(e.message));
  const loadGroup = (id: number) => api<{ students: Student[] }>(`/groups/teaching/${id}`).then((d) => setStudents(d.students)).catch((e) => setError(e.message));
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (active !== null) { setDetail(null); void loadGroup(active); } }, [active]);

  const group = groups.find((g) => g.id === active);

  return (
    <div className="stack" style={{ gap: 20 }}>
      <h1>{t('teacher.title')}</h1>
      {error && <div className="error-text">{error}</div>}
      <form className="card row" onSubmit={(e) => { e.preventDefault(); api<Group>('/groups', { body: { name } }).then((g) => { setName(''); setActive(g.id); void load(); }); }}>
        <input className="input" style={{ flex: 1, minWidth: 200 }} placeholder={t('teacher.groupName')} value={name} onChange={(e) => setName(e.target.value)} required />
        <button className="btn primary">＋ {t('teacher.create')}</button>
      </form>
      <div className="row">
        {groups.map((g) => (
          <button key={g.id} className={`btn ${g.id === active ? 'primary' : ''}`} onClick={() => setActive(g.id)}>{g.name} · {g.members}</button>
        ))}
      </div>
      {group && (
        <div className="card stack">
          <div className="row">
            <h2>{group.name}</h2><div className="spacer" />
            <span className="small muted">{t('teacher.code')}:</span>
            <span className="chip" style={{ fontSize: 16, letterSpacing: '0.15em' }}>{group.invite_code}</span>
            <button className="btn sm danger" onClick={() => { if (confirm(t('teacher.confirmDelete'))) api(`/groups/teaching/${group.id}`, { method: 'DELETE' }).then(() => { setActive(null); void load(); }); }}>{t('teacher.delete')}</button>
          </div>
          {students.length === 0 ? <div className="empty">{t('teacher.noStudents')}</div> : (
            <div style={{ overflowX: 'auto' }}>
              <table className="table">
                <thead><tr><th>{t('auth.name')}</th><th>{t('stats.today')}</th><th>{t('stats.total')}</th>{levelIds.map((id) => <th key={id}>{id}</th>)}<th>{t('stats.accuracy')}</th><th /></tr></thead>
                <tbody>
                  {students.map((s) => (
                    <tr key={s.id}>
                      <td><b>{s.name}</b><div className="small muted">{s.email}</div></td>
                      <td>{formatDuration(s.time_today, units)}</td>
                      <td>{formatDuration(s.time_total, units)}</td>
                      {levelIds.map((id) => <td key={id}>{s.progress[id]?.known ?? 0}</td>)}
                      <td>{s.quiz.questions ? Math.round((s.quiz.correct / s.quiz.questions) * 100) + '%' : '—'}</td>
                      <td className="row" style={{ justifyContent: 'flex-end' }}>
                        <button className="btn sm" onClick={() => api<Overview & { name: string }>(`/groups/teaching/${group.id}/students/${s.id}`).then(setDetail)}>{t('teacher.details')}</button>
                        <button className="btn sm ghost danger" onClick={() => api(`/groups/teaching/${group.id}/students/${s.id}`, { method: 'DELETE' }).then(() => loadGroup(group.id))}>{t('teacher.remove')}</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      {detail && (
        <div className="stack">
          <div className="row"><h2>{detail.name}</h2><div className="spacer" /><button className="btn sm" onClick={() => setDetail(null)}>{t('common.close')}</button></div>
          <TimeReport data={detail} />
        </div>
      )}
    </div>
  );
}
