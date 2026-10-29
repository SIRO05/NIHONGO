import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Loading } from '@/components/Loading';
import { ProgressBar } from '@/components/ProgressBar';
import { useActivity } from '@/hooks/studyTimer';
import { useMyStats } from '@/hooks/useMyStats';
import { useLocal, useMeaningLocal, useT } from '@/i18n';
import { useLevels, useWords } from '@/lib/content';
import { formatDuration } from '@/lib/format';
import type { LevelId } from '@/lib/types';
import { sectionStats, useProgress } from '@/store/progress';
import { Icon } from '@/components/Icon';


export function LevelPage() {
  const { id } = useParams<{ id: LevelId }>();
  const t = useT();
  const L = useLocal();
  const M = useMeaningLocal();
  const levels = useLevels();
  const items = useProgress((s) => s.items);
  const words = useWords(id ?? 'N5');
  // the words of each section by their real ids (JMdict numbers, «N5-w1311110»), not by position: marks made in the
  // dictionary and in word books (shared ids) count in the section, the same numbers as on the section page
  const bySection = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const w of words.data ?? []) {
      const list = m.get(w.sectionKey) ?? [];
      list.push(w.id);
      m.set(w.sectionKey, list);
    }
    return m;
  }, [words.data]);
  const stats = useMyStats();
  useActivity('other', id ?? '');
  const level = levels.data?.find((l) => l.id === id);
  if (!level) return <Loading error={levels.error || (!!levels.data && !level)} />;
  const units = { h: t('time.h'), m: t('time.m'), s: t('time.s') };

  return (
    <div className={`lv-${level.id} stack`} style={{ gap: 28 }}>
      <div className="crumbs"><Link to="/levels">{t('nav.levels')}</Link> / <span>{level.id}</span></div>
      <div className="level-hero">
        <span className="kanji-bg">{level.id}</span>
        <div className="jp" style={{ fontSize: 14, opacity: 0.9 }}>{level.book.title}</div>
        <h1 style={{ color: '#fff', fontSize: 34, margin: '6px 0' }}>JLPT {level.id}</h1>
        <div style={{ opacity: 0.9 }}>{level.book.title_en} · {t('level.words', { n: level.count })}</div>
      </div>
      {level.chapters.map((ch) => (
        <section key={ch.n} className="stack">
          <div>
            <div className="chip">{t('level.chapter', { n: ch.n })}</div>
            <h2 style={{ marginTop: 8 }}>
              <span className="jp">{ch.title.ja}</span>
              {ch.title.ja !== L(ch.title) && <span className="muted" style={{ fontWeight: 500, fontSize: 16 }}> · {L(ch.title)}</span>}
            </h2>
          </div>
          <div className="grid cols-4">
            {ch.sections.map((s) => {
              const p = sectionStats(items, bySection.get(s.key) ?? []);
              if (!words.data) p.total = s.range[1] - s.range[0] + 1; // still loading: the size, no marks yet
              const sec = stats?.time.by_scope[s.key]?.total;
              return (
                <Link key={s.key} to={`/section/${s.key}`} className="card sec-card">
                  <div className="row"><span className="num">SECTION {s.n}</span><div className="spacer" />
                    <span className="small muted">№{s.range[0]}–{s.range[1]}</span></div>
                  <div className="ja">{s.title.ja}</div>
                  <div className="small muted">{M(s.title)}</div>
                  <ProgressBar known={p.known} learning={p.learning} total={p.total} />
                  <div className="row small muted">
                    <span>{t('level.progress', { known: p.known, total: p.total })}</span>
                    <div className="spacer" />
                    {sec ? <span><Icon n="timer" /> {formatDuration(sec, units)}</span> : null}
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
