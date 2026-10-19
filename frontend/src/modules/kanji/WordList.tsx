import { Link } from 'react-router-dom';
import { AudioButton } from '@/components/AudioButton';
import { useT } from '@/i18n';
import { wordSound } from '@/lib/content';
import type { CardStatus, Word } from '@/lib/types';
import { useProgress } from '@/store/progress';
import { useSettings } from '@/store/settings';
import { FallbackMark } from './FlashCards';

const NEXT: Record<CardStatus, CardStatus> = { new: 'learning', learning: 'known', known: 'new' };

export function WordList({ words, showSection = false }: { words: Word[]; showSection?: boolean }) {
  const t = useT();
  const transLang = useSettings((s) => s.transLang);
  const items = useProgress((s) => s.items);
  const setStatus = useProgress((s) => s.setStatus);
  return (
    <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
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
                <td><AudioButton sound={wordSound(w)} label="" /></td>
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
