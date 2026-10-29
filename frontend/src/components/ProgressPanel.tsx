import { useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useT, type TKey } from '@/i18n';
import { useLibrary } from '@/lib/books';
import { useLevels } from '@/lib/content';
import { useOwnCards } from '@/lib/ownCards';
import type { QuizLog, WritingLog, WritingMode } from '@/lib/practice';
import { useAuth } from '@/store/auth';
import { useProgress } from '@/store/progress';
import { useStudy } from '@/store/studyState';
import { Icon } from '@/components/Icon';

const DICT = /^(N[1-5])-/;
const WEEK = 7 * 24 * 3600 * 1000;

/** One line of progress: known (green) and learning (orange) out of all. */
function Bar({ label, known, learning, total, to }: { label: string; known: number; learning: number; total?: number; to?: string }) {
  const t = useT();
  const all = Math.max(total ?? known + learning, 1);
  const pct = Math.round((known / all) * 100);
  const name = to ? <Link to={to}>{label}</Link> : <span>{label}</span>;
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="row small" style={{ gap: 8 }}>
        <b className="jp" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</b>
        <div className="spacer" />
        <span className="muted" style={{ whiteSpace: 'nowrap' }}>
          <Icon n="check" /> {known} · ◐ {learning}{total ? ` / ${total}` : ''}{total ? ` · ${pct}%` : ''}
        </span>
      </div>
      <div className="bar" title={`${t('status.known')}: ${known} · ${t('status.learning')}: ${learning}`}>
        <span className="known" style={{ width: `${(known / all) * 100}%` }} />
        <span className="learning" style={{ width: `${(learning / all) * 100}%` }} />
      </div>
    </div>
  );
}

/** A number with what it is, in a small tile. */
const Tile = ({ label, value, sub }: { label: string; value: string | number; sub?: string }) => (
  <div className="card stat"><span>{label}</span><b>{value}</b>{sub && <span className="small muted">{sub}</span>}</div>
);

/**
 * «Мой прогресс»: everything learnt, part by part — the dictionary by level, each word book, one's own kanji; kanji
 * writing in each mode (meaning + furigana → kanji, audio → kanji): kanji practised, passed (≥ 80 %), the average
 * best mark, this week; the tests by kind with their accuracy. A guest sees their progress in this browser.
 */
export function ProgressPanel() {
  const t = useT();
  const user = useAuth((s) => s.user);
  const items = useProgress((s) => s.items);
  const levels = useLevels();
  const lib = useLibrary();
  const own = useOwnCards();
  const writing = useStudy((s) => s.items['p:writing']?.value as WritingLog | undefined);
  const quiz = useStudy((s) => s.items['p:quiz']?.value as Record<string, QuizLog> | undefined);
  useEffect(() => { if (!own.loaded) void own.load(!!user); }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const groups = useMemo(() => {
    const dict: Record<string, { known: number; learning: number }> = {};
    const books: Record<string, { known: number; learning: number }> = {};
    const mine = { known: 0, learning: 0 };
    for (const [id, it] of Object.entries(items)) {
      const st = (it as { status?: string }).status;
      if (st !== 'known' && st !== 'learning') continue;
      const m = DICT.exec(id);
      const g = m ? (dict[m[1]] ??= { known: 0, learning: 0 })
        : id.startsWith('own-') ? mine
          : (books[id.replace(/-\d+$/, '')] ??= { known: 0, learning: 0 });
      g[st] += 1;
    }
    return { dict, books, mine };
  }, [items]);

  const levelList = Array.isArray(levels.data) ? levels.data : [];
  const modes: WritingMode[] = ['meaning', 'audio'];
  const quizModes = ['meaning', 'reverse', 'reading', 'listening'];

  return (
    <div className="stack" style={{ gap: 18 }}>
      <h2 style={{ margin: 0 }}>{t('pg.title')}</h2>

      <div className="card stack" style={{ gap: 12 }}>
        <h3 style={{ margin: 0 }}>{t('pg.dictionary')}</h3>
        {levelList.map((lv) => (
          <Bar key={lv.id} label={lv.id} to={`/level/${lv.id}`} total={lv.count}
            known={groups.dict[lv.id]?.known ?? 0} learning={groups.dict[lv.id]?.learning ?? 0} />
        ))}
        {Object.keys(groups.books).length > 0 && <h3 style={{ margin: '8px 0 0' }}>{t('pg.wordBooks')}</h3>}
        {Object.entries(groups.books).map(([id, g]) => {
          const b = lib.data?.find((x) => x.id === id);
          return <Bar key={id} label={b?.title ?? id} to={`/wordbook/${id}`} known={g.known} learning={g.learning} />;
        })}
        {(own.cards.length > 0 || groups.mine.known + groups.mine.learning > 0) && (
          <Bar label={t('own.title')} to="/my-kanji" total={own.cards.length || undefined} known={groups.mine.known} learning={groups.mine.learning} />
        )}
      </div>

      <div className="card stack" style={{ gap: 12 }}>
        <h3 style={{ margin: 0 }}>{t('pg.writing')}</h3>
        <div className="grid cols-2">
          {modes.map((m) => {
            const rows = Object.values(writing?.[m] ?? {});
            const passed = rows.filter((r) => r.pass > 0).length;
            const avg = rows.length ? Math.round(rows.reduce((s, r) => s + r.best, 0) / rows.length) : 0;
            const week = rows.filter((r) => Date.now() - Date.parse(r.at) < WEEK).length;
            return (
              <div key={m} className="stack" style={{ gap: 8 }}>
                <b className="small">{t(m === 'meaning' ? 'wr.modeMeaning' : 'wr.modeAudio')}</b>
                <div className="grid" style={{ gap: 8, gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
                  <Tile label={t('pg.kanji')} value={rows.length} />
                  <Tile label={t('pg.passed')} value={passed} sub={rows.length ? `${Math.round((passed / rows.length) * 100)}%` : undefined} />
                  <Tile label={t('pg.avgBest')} value={`${avg}%`} sub={t('pg.week', { n: week })} />
                </div>
                <div className="bar"><span className="known" style={{ width: `${rows.length ? (passed / rows.length) * 100 : 0}%` }} /></div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="card stack" style={{ gap: 12 }}>
        <h3 style={{ margin: 0 }}>{t('pg.tests')}</h3>
        <div className="grid" style={{ gap: 8, gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))' }}>
          {quizModes.map((m) => {
            const q = quiz?.[m];
            const acc = q?.total ? Math.round((q.correct / q.total) * 100) : 0;
            return <Tile key={m} label={t(`quiz.mode.${m}` as TKey)} value={q ? `${acc}%` : '—'} sub={q ? t('pg.testsSub', { n: q.n, last: q.last }) : t('pg.noTests')} />;
          })}
        </div>
      </div>
    </div>
  );
}
