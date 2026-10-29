import { useState } from 'react';
import { useT } from '@/i18n';
import type { Book } from '@/lib/books';
import { useProgress } from '@/store/progress';
import { Icon } from '@/components/Icon';

/** The old private Tango build kept marks as "N3-0027" (level + word number). A word book of the same level imported
 *  now has the same numbers: offer to move those marks to the book's words ("my-…-27"). */
export function OldMarks({ bookId, book }: { bookId: string; book: Book }) {
  const t = useT();
  const items = useProgress((s) => s.items);
  const moveMarks = useProgress((s) => s.moveMarks);
  const [moved, setMoved] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const nums = new Set(book.groups.flatMap((g) => g.units).flatMap((u) => u.words ?? []).map((w) => w.n));
  const re = new RegExp(`^${book.level}-(\\d{4})$`);
  const pairs = Object.entries(items)
    .filter(([id, c]) => re.test(id) && c.status !== 'new' && nums.has(Number(re.exec(id)![1])))
    .map(([id]) => [id, `${bookId}-${Number(re.exec(id)![1])}`] as [string, string]);
  if (moved) return <p className="small" style={{ margin: 0 }}><Icon n="done" /> {t('imp.oldMarksMoved', { n: moved })}</p>;
  if (!nums.size || !pairs.length) return null;
  return (
    <div className="notice"><span style={{ fontSize: 22 }}><Icon n="pin" /></span>
      <span className="stack" style={{ gap: 6 }}>
        <span className="small">{t('imp.oldMarks', { n: pairs.length, level: book.level })}</span>
        <button className="btn sm" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={async () => {
          setBusy(true); setFailed(false);
          const n = pairs.length;
          if (await moveMarks(pairs)) setMoved(n); else setFailed(true);
          setBusy(false);
        }}>{busy ? '…' : t('imp.oldMarksMove')}</button>
        {failed && <span className="small error-text">{t('imp.oldMarksFail')}</span>}
      </span>
    </div>
  );
}
