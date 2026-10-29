import { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router-dom';
import { AudioButton } from '@/components/AudioButton';
import { useT } from '@/i18n';
import { wordSound } from '@/lib/content';
import type { CardStatus, Word } from '@/lib/types';
import { useProgress } from '@/store/progress';
import { useSettings } from '@/store/settings';
import { FallbackMark } from './FlashCards';
import { useFixedWords } from '@/lib/wordFixes';
import { Icon } from '@/components/Icon';
const WordFixDialog = lazy(() => import('@/components/WordFixDialog'));

const NEXT: Record<CardStatus, CardStatus> = { new: 'learning', learning: 'known', known: 'new' };

export function WordList({ words: raw, showSection = false }: { words: Word[]; showSection?: boolean }) {
  const t = useT();
  const words = useFixedWords(raw);
  const [report, setReport] = useState<Word | null>(null);
  const transLang = useSettings((s) => s.transLang);
  const items = useProgress((s) => s.items);
  const setStatus = useProgress((s) => s.setStatus);
  return (
    <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
      {report && <Suspense fallback={null}><WordFixDialog word={report} onClose={() => setReport(null)} /></Suspense>}
      <table className="table">
        <thead>
          <tr>
            <th>{t('list.num')}</th><th>{t('list.word')}</th><th>{t('list.reading')}</th><th>{t('list.meaning')}</th>
            <th /><th>{t('list.status')}</th>
          </tr>
        </thead>
        <tbody>
          {words.map((w) => {
            const st = items[w.id]?.status ?? 'new';
            return (
              <tr key={w.id} className={`lv-${w.level}`}>
                <td className="small muted">
                  {showSection ? <Link to={`/section/${w.sectionKey}`} className="chip">{w.level} · {w.num}</Link> : w.num}
                </td>
                <td className="jp" style={{ fontSize: 19, fontWeight: 700 }}>{w.word}</td>
                <td className="jp">{w.reading}</td>
                <td>{w.tr[transLang]} <FallbackMark word={w} field="tr" lang={transLang} /></td>
                <td className="row" style={{ gap: 2, flexWrap: 'nowrap' }}>
                  <AudioButton sound={wordSound(w)} label="" flag={false} />
                  <button className="audio-flag" title={t('wf.report')} aria-label={t('wf.report')} onClick={() => setReport(w)}><Icon n="flag" /></button>
                </td>
                <td>
                  <button className={`chip ${st === 'known' ? 'good' : st === 'learning' ? 'warn' : 'gray'}`}
                    style={{ border: 0, cursor: 'pointer' }} onClick={() => setStatus(w.id, NEXT[st])}>
                    {t(`status.${st}`)}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
