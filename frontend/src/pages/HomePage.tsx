import { WordBookList } from '@/modules/textbooks/WordBookPages';
import { Link } from 'react-router-dom';
import { GuestHint } from '@/components/GuestHint';
import { ProgressBar } from '@/components/ProgressBar';
import { useActivity } from '@/hooks/studyTimer';
import { useMyStats } from '@/hooks/useMyStats';
import { useT } from '@/i18n';
import { idPrefix, useLevels } from '@/lib/content';
import { formatDuration } from '@/lib/format';
import type { Level } from '@/lib/types';
import { MODULES } from '@/modules/registry';
import { TodayPanel } from '@/modules/textbooks/TodayPanel';
import { useAuth } from '@/store/auth';
import { useProgress } from '@/store/progress';
import { Icon } from '@/components/Icon';

const KANJI_BG: Record<string, string> = { N5: '言', N4: '話', N3: '語', N2: '彙', N1: '辞' };

export function useLevelProgress() {
  const items = useProgress((s) => s.items);
  return (level: Level) => {
    let known = 0, learning = 0;
    const prefix = idPrefix(level);
    for (const [id, c] of Object.entries(items)) {
      if (!id.startsWith(prefix)) continue;
      if (c.status === 'known') known++;
      else if (c.status === 'learning') learning++;
    }
    return { known, learning };
  };
}

export function LevelCards() {
  const t = useT();
  const levels = useLevels();
  const prog = useLevelProgress();
  if (!levels.data) return <div className="muted">{levels.error ? t('common.contentMissing') : t('common.loading')}</div>;
  return (
    <div className="grid cols-2">
      {levels.data.map((lv) => {
        const p = prog(lv);
        return (
          <Link key={lv.id} to={`/level/${lv.id}`} className={`lv-${lv.id}`}>
            <div className="level-hero sec-card">
              <span className="kanji-bg">{KANJI_BG[lv.id]}</span>
              <div style={{ fontSize: 13, opacity: 0.85, fontWeight: 600 }}>JLPT</div>
              <div style={{ fontSize: 44, fontWeight: 800, lineHeight: 1 }}>{lv.id}</div>
              <div className="jp" style={{ fontWeight: 600 }}>{lv.book.title}</div>
              <div style={{ opacity: 0.85, fontSize: 13 }}>{t('level.words', { n: lv.count })} · {t('level.structure', { c: lv.chapters.length, s: lv.chapters.reduce((a, c) => a + c.sections.length, 0) })}</div>
              <div style={{ background: 'rgba(255,255,255,0.25)', height: 6, borderRadius: 9, overflow: 'hidden', marginTop: 6 }}>
                <div style={{ width: `${(p.known / lv.count) * 100}%`, background: '#fff', height: '100%' }} />
              </div>
              <div style={{ fontSize: 13, opacity: 0.9 }}>{t('level.progress', { known: p.known, total: lv.count })}</div>
            </div>
          </Link>
        );
      })}
    </div>
  );
}

export function HomePage() {
  const t = useT();
  const user = useAuth((s) => s.user);
  const stats = useMyStats();
  useActivity('other');
  const units = { h: t('time.h'), m: t('time.m'), s: t('time.s') };
  const known = stats ? Object.values(stats.progress).reduce((a, p) => a + p.known, 0) : null;

  return (
    <div className="stack" style={{ gap: 28 }}>
      <div>
        <h1>{user ? t('home.hello', { name: user.name }) : t('home.welcome')}</h1>
        <p className="muted" style={{ margin: '6px 0 0' }}>{t('app.tagline')}. {t('home.continue')}</p>
      </div>
      {user && stats ? (
        <div className="grid cols-4">
          <div className="card stat"><span>{t('home.today')}</span><b>{formatDuration(stats.time.today, units)}</b></div>
          <div className="card stat"><span>{t('home.totalTime')}</span><b>{formatDuration(stats.time.total, units)}</b></div>
          <div className="card stat"><span>{t('home.known')}</span><b>{known}</b></div>
          <div className="card stat"><span>{t('stats.quizzes')}</span><b>{stats.quiz.quizzes}</b></div>
        </div>
      ) : (
        <GuestHint />
      )}
      <TodayPanel />
      <section className="stack">
        <h2>{t('home.levels')}</h2>
        <LevelCards />
      </section>
      <section className="stack">
        <h2>{t('home.modules')}</h2>
        <div className="grid cols-3">
          {MODULES.map((m) => (
            <Link key={m.id} to={m.path} className="card sec-card" style={{ opacity: m.status === 'soon' ? 0.75 : 1 }}>
              <div className="row">
                <div className="brand-mark" style={{ width: 42, height: 42, fontSize: 22 }}>{m.icon}</div>
                <h3>{t(m.title)}</h3>
                <div className="spacer" />
                {m.status === 'soon' && <span className="chip gray">{t('module.soon')}</span>}
              </div>
              <p className="small muted" style={{ margin: 0 }}>{t(m.description)}</p>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

export function LevelsPage() {
  const t = useT();
  useActivity('other');
  return (
    <div className="stack" style={{ gap: 24 }}>
      <h1>{t('nav.levels')}</h1>
      <LevelCards />
      <OwnCardsLink />
      <WordBookList />
      <ProgressBarLegend />
    </div>
  );
}

/** «Мои кандзи»: the cards the user made, studied like a section of the dictionary. */
function OwnCardsLink() {
  const t = useT();
  return (
    <Link to="/my-kanji" className="card row" style={{ gap: 14, padding: 14, textDecoration: 'none', color: 'inherit' }}>
      <span className="jp" style={{ fontSize: 34 }}><Icon n="write" /></span>
      <div className="stack" style={{ gap: 2 }}>
        <b>{t('own.title')}</b>
        <span className="small muted">{t('own.linkHint')}</span>
      </div>
    </Link>
  );
}

function ProgressBarLegend() {
  const t = useT();
  return (
    <div className="row small muted">
      <div style={{ width: 120 }}><ProgressBar known={2} learning={1} total={4} /></div>
      {t('status.known')} / {t('status.learning')}
    </div>
  );
}
