import { useMemo } from 'react';
import { Icon } from '@/components/Icon';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { GuestHint } from '@/components/GuestHint';
import { Loading } from '@/components/Loading';
import { ProgressBar } from '@/components/ProgressBar';
import { useActivity, type Activity } from '@/hooks/studyTimer';
import { useMyStats } from '@/hooks/useMyStats';
import { useMeaningLocal, useT } from '@/i18n';
import { findSection, useLevels, useWords } from '@/lib/content';
import { clock, formatDuration } from '@/lib/format';
import type { LevelId } from '@/lib/types';
import { FlashCards } from '@/modules/kanji/FlashCards';
import { Quiz } from '@/modules/kanji/Quiz';
import { WordList } from '@/modules/kanji/WordList';
import { Writing } from '@/modules/kanji/Writing';
import { useAuth } from '@/store/auth';
import { sectionStats, useProgress } from '@/store/progress';

type Tab = 'cards' | 'list' | 'quiz' | 'write';
const ACTIVITY: Record<Tab, Activity> = { cards: 'kanji_cards', list: 'kanji_list', quiz: 'quiz', write: 'kanji_writing' };

export function SectionPage() {
  const { key = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'cards';
  const t = useT();
  const M = useMeaningLocal();
  const nav = useNavigate();
  const user = useAuth((s) => s.user);
  const levels = useLevels();
  const levelId = key.split('-')[0] as LevelId;
  const words = useWords(levelId);
  const items = useProgress((s) => s.items);
  const stats = useMyStats();
  const timer = useActivity(ACTIVITY[tab], key);

  const found = levels.data ? findSection(levels.data, key) : null;
  const sectionWords = useMemo(() => (words.data ?? []).filter((w) => w.sectionKey === key), [words.data, key]);
  const chapterWords = useMemo(
    () => (words.data ?? []).filter((w) => found && w.chapter === found.chapter.n),
    [words.data, found],
  );
  if (!found || !words.data) return <Loading error={levels.error || words.error || (!!levels.data && !found)} />;

  const { level, chapter, section } = found;
  const flat = level.chapters.flatMap((c) => c.sections);
  const pos = flat.findIndex((s) => s.key === key);
  const prev = flat[pos - 1], next = flat[pos + 1];
  const p = sectionStats(items, sectionWords.map((w) => w.id));
  const units = { h: t('time.h'), m: t('time.m'), s: t('time.s') };
  const savedTime = stats?.time.by_scope[key]?.total ?? 0;

  return (
    <div className={`lv-${level.id} stack`} style={{ gap: 22 }}>
      <div>
        <div className="crumbs">
          <Link to="/levels">{t('nav.levels')}</Link> / <Link to={`/level/${level.id}`}>{level.id}</Link> /
          <span>{t('level.chapter', { n: chapter.n })} · <span className="jp">{chapter.title.ja}</span></span>
        </div>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div>
            <div className="chip">SECTION {section.n} · №{section.range[0]}–{section.range[1]}</div>
            <h1 style={{ marginTop: 8 }}><span className="jp">{section.title.ja}</span>
              <span className="muted" style={{ fontSize: 18, fontWeight: 500 }}> · {M(section.title)}</span></h1>
          </div>
          <div className="spacer" />
          {stats ? (
            <div className="card stat" style={{ padding: '10px 16px', minWidth: 190 }}>
              <span><Icon n="timer" /> {t('section.time')}</span>
              <b style={{ fontSize: 18 }}>{formatDuration(savedTime + timer.sessionSeconds, units)}</b>
              <span className="small">{t('section.timeSession')}: {clock(timer.sessionSeconds)} · {t(`activity.${ACTIVITY[tab]}`)}</span>
            </div>
          ) : null}
        </div>
        <div className="row" style={{ marginTop: 14 }}>
          <div style={{ flex: 1, maxWidth: 360 }}><ProgressBar known={p.known} learning={p.learning} total={p.total} /></div>
          <span className="small muted">{t('level.progress', { known: p.known, total: p.total })}</span>
        </div>
      </div>

      {!user && <GuestHint compact />}

      <div className="row">
        <div className="tabs">
          {(['cards', 'list', 'quiz', 'write'] as Tab[]).map((tb) => (
            <button key={tb} className={tab === tb ? 'active' : ''} onClick={() => setParams({ tab: tb }, { replace: true })}>{t(`section.${tb}`)}</button>
          ))}
        </div>
      </div>

      {tab === 'cards' && <FlashCards words={sectionWords} sectionLabel={() => [String(section.n), section.title.ja]} />}
      {tab === 'list' && <WordList words={sectionWords} />}
      {tab === 'quiz' && <Quiz words={sectionWords} distractors={chapterWords} scope={key} />}
      {tab === 'write' && <Writing words={sectionWords} />}

      <div className="row" style={{ marginTop: 12 }}>
        {prev ? <button className="btn" onClick={() => nav(`/section/${prev.key}?tab=${tab}`)}>← {t('section.prev')}</button> : <span />}
        <div className="spacer" />
        <Link className="btn ghost" to={`/level/${level.id}`}>{t('section.back')}</Link>
        <div className="spacer" />
        {next ? <button className="btn" onClick={() => nav(`/section/${next.key}?tab=${tab}`)}>{t('section.next')} →</button> : <span />}
      </div>
    </div>
  );
}
