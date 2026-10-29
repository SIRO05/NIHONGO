import { Link } from 'react-router-dom';
import { useLocal, useT } from '@/i18n';
import { useLibrary } from '@/lib/books';
import { findSection, useLevels } from '@/lib/content';
import { formatDuration } from '@/lib/format';
import type { Overview } from '@/lib/types';

/** Time controller report — used on the student's own page, in the teacher panel and in the admin panel. */
export function TimeReport({ data }: { data: Overview }) {
  const t = useT();
  const L = useLocal();
  const levels = useLevels();
  const lib = useLibrary();
  const units = { h: t('time.h'), m: t('time.m'), s: t('time.s') };
  const fmt = (s: number) => formatDuration(s, units);
  const acts = Object.entries(data.time.by_activity).sort((a, b) => b[1] - a[1]);
  const maxAct = Math.max(1, ...acts.map(([, v]) => v));
  const maxDay = Math.max(1, ...data.time.by_day.map((d) => d.seconds));
  const scopes = Object.entries(data.time.by_scope).sort((a, b) => b[1].total - a[1].total);
  const acc = data.quiz.questions ? Math.round((data.quiz.correct / data.quiz.questions) * 100) : 0;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="grid cols-4">
        <div className="card stat"><span>{t('stats.total')}</span><b>{fmt(data.time.total)}</b></div>
        <div className="card stat"><span>{t('stats.today')}</span><b>{fmt(data.time.today)}</b></div>
        {Object.entries(data.progress).filter(([lv]) => /^N[1-5]$/.test(lv)).map(([lv, p]) => (
          <div key={lv} className={`card stat lv-${lv}`}><span>{lv} · {t('status.known')} / {t('status.learning')}</span>
            <b style={{ color: 'var(--accent)' }}>{p.known} <span className="muted" style={{ fontSize: 16 }}>/ {p.learning}</span></b></div>
        ))}
        <div className="card stat"><span>{t('stats.quizzes')} · {t('stats.accuracy')}</span><b>{data.quiz.quizzes} · {acc}%</b></div>
      </div>

      {data.time.total === 0 ? <div className="card empty">{t('stats.empty')}</div> : (
        <div className="grid cols-2">
          <div className="card stack">
            <h3>{t('stats.byActivity')}</h3>
            {acts.map(([a, v]) => (
              <div key={a}>
                <div className="row small"><span>{t(`activity.${a}` as never)}</span><div className="spacer" /><b>{fmt(v)}</b></div>
                <div className="bar"><span className="known" style={{ width: `${(v / maxAct) * 100}%` }} /></div>
              </div>
            ))}
          </div>
          <div className="card stack">
            <h3>{t('stats.byDay')}</h3>
            <div className="chart">
              {data.time.by_day.map((d) => (
                <div key={d.day} title={`${d.day}: ${fmt(d.seconds)}`} style={{ height: `${(d.seconds / maxDay) * 100}%` }} />
              ))}
            </div>
            <div className="row small muted"><span>{data.time.by_day[0]?.day}</span><div className="spacer" /><span>{data.time.by_day.at(-1)?.day}</span></div>
          </div>
        </div>
      )}

      {scopes.length > 0 && (
        <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
          <h3 style={{ padding: '16px 16px 4px' }}>{t('stats.bySection')}</h3>
          <table className="table">
            <tbody>
              {scopes.map(([key, v]) => {
                const f = levels.data ? findSection(levels.data, key) : null;
                return (
                  <tr key={key}>
                    <td style={{ width: 120 }}><span className={`chip lv-${key.split('-')[0]}`}>{key.includes(':') ? key.split(':')[0].split('-')[0] : key}</span></td>
                    <td>{f ? <Link to={`/section/${key}`}><span className="jp">{f.section.title.ja}</span> <span className="muted small">{L(f.section.title)}</span></Link>
                      : key === 'own' ? <Link to="/my-kanji">{t('own.title')}</Link>
                      : key.includes(':') ? <Link to={`/${lib.data?.find((b) => b.id === key.split(':')[0])?.category === 'vocab' ? 'wordbook' : 'book'}/${key.split(':')[0]}/${key.split(':')[1]}`}><span className="jp">{lib.data?.find((b) => b.id === key.split(':')[0])?.title ?? key.split(':')[0]}</span> <span className="muted small">{key.split(':')[1]}</span></Link>
                      : key}</td>
                    <td className="small muted">{Object.entries(v.activities).map(([a, s]) => `${t(`activity.${a}` as never)}: ${fmt(s)}`).join(' · ')}</td>
                    <td style={{ textAlign: 'right' }}><b>{fmt(v.total)}</b></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
