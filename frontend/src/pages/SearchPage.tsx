import { useMemo, useState } from 'react';
import { Loading } from '@/components/Loading';
import { useActivity } from '@/hooks/studyTimer';
import { useT } from '@/i18n';
import { useAllWords, useLevels } from '@/lib/content';
import { WordList } from '@/modules/kanji/WordList';

const norm = (s: string) => s.toLowerCase().replace(/[（）()〜~・]/g, '');

export function SearchPage() {
  const t = useT();
  const all = useAllWords();
  const levels = useLevels();
  const [q, setQ] = useState('');
  const [level, setLevel] = useState<string>('all');
  useActivity('kanji_list', 'search');

  const results = useMemo(() => {
    const needle = norm(q.trim());
    if (!all.data || !needle) return [];
    return all.data
      .filter((w) => level === 'all' || w.level === level)
      .filter((w) => [w.word, w.reading, w.tr.en, w.tr.ru, w.tr.uz].some((f) => norm(f).includes(needle)))
      .slice(0, 300);
  }, [all.data, q, level]);

  if (!all.data) return <Loading error={all.error} />;
  return (
    <div className="stack">
      <h1>{t('nav.search')}</h1>
      <div className="row">
        <input className="input" style={{ flex: 1, minWidth: 240, fontSize: 17, padding: '12px 16px' }} autoFocus
          placeholder={t('search.placeholder')} value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="tabs">
          {['all', ...(levels.data ?? []).map((l) => l.id)].map((l) => (
            <button key={l} className={level === l ? 'active' : ''} onClick={() => setLevel(l)}>{l === 'all' ? t('common.all') : l}</button>
          ))}
        </div>
      </div>
      {q.trim() && <div className="small muted">{results.length ? t('search.results', { n: results.length }) : t('search.none')}</div>}
      {results.length > 0 && <WordList words={results} showSection />}
    </div>
  );
}
