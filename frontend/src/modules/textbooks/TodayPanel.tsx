import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '@/i18n';
import { useLibrary } from '@/lib/books';
import { dueCards, useStudy, type Card, type LastVisit } from '@/store/studyState';
import { Icon } from '@/components/Icon';

/** "Today" block for the home page: due reviews and the lesson to continue. */
export function TodayPanel() {
  const t = useT();
  const items = useStudy((s) => s.items);
  const lib = useLibrary();
  const last = items.last?.value as LastVisit | undefined;
  const cards = useMemo(() => Object.values(items).map((v) => v.value as Card | null)
    .filter((c): c is Card => !!c && typeof c === 'object' && 'sched' in c), [items]);
  const due = dueCards(cards).length;
  const lastBook = last && lib.data?.find((b) => b.id === last.book);
  return (
    <div className="grid cols-2">
      <Link to="/review" className="card sec-card row" style={{ flexWrap: 'nowrap' }}>
        <div className="brand-mark" style={{ width: 46, height: 46, fontSize: 22 }}>復</div>
        <div className="stack" style={{ gap: 2 }}>
          <b>{t('review.title')}</b>
          <span className="small muted">{cards.length ? (due ? t('review.due', { n: due }) : t('review.none')) : t('review.empty')}</span>
        </div>
        <div className="spacer" />
        {due > 0 && <span className="chip warn" style={{ fontSize: 16 }}>{due}</span>}
      </Link>
      {lastBook && last ? (
        <Link to={`/book/${last.book}/${last.unit}?skill=${last.skill}`} className="card sec-card row" style={{ flexWrap: 'nowrap' }}>
          <div className="brand-mark" style={{ width: 46, height: 46, fontSize: 22 }}><Icon n="play" /></div>
          <div className="stack" style={{ gap: 2, minWidth: 0 }}>
            <b>{t('lib.continue', { title: '' }).replace(/[:：]\s*$/, '')}</b>
            <span className="small muted jp">{lastBook.title} · {last.unit}</span>
          </div>
        </Link>
      ) : (
        <Link to="/method" className="card sec-card row" style={{ flexWrap: 'nowrap' }}>
          <div className="brand-mark" style={{ width: 46, height: 46, fontSize: 22 }}><Icon n="book" /></div>
          <div className="stack" style={{ gap: 2 }}>
            <b>{t('method.title')}</b>
            <span className="small muted">{t('lib.method')}</span>
          </div>
        </Link>
      )}
    </div>
  );
}
