import { useState } from 'react';
import { useT } from '@/i18n';
import { invalidateLibrary, pageUrl, type Book, type TestBlock, type Unit } from '@/lib/books';
import { saveStructure } from '@/lib/imports';
import { Icon } from '@/components/Icon';

/**
 * «Проверить тест» (the owner / the admin): the test made offline from the book's answer pages
 * (tools/textbook_tests.py) before it is shown to anyone. The answer pages are beside it; what the recognition was not
 * sure of is marked «?» and listed first. A tap on an option makes it the right answer; questions are added / removed.
 * «Подтвердить» puts the test into the lesson's «Тест» tab (for the owner's class too); «Удалить черновик» drops it.
 */
export function TestDraftPanel({ book, unit, onOpenPage, onSaved }: {
  book: Book; unit: Unit; onOpenPage: (p: number) => void; onSaved: () => void;
}) {
  const t = useT();
  const draft = unit.testDraft!;
  const [blocks, setBlocks] = useState<TestBlock[]>(() => structuredClone(draft.blocks));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [onlyDoubt, setOnlyDoubt] = useState(false);
  const items = blocks.flatMap((b) => b.items);
  const doubt = items.filter((it) => it.doubt || !it.a).length;

  const edit = (bi: number, fn: (b: TestBlock) => TestBlock) => setBlocks((bs) => bs.map((b, i) => (i === bi ? fn(b) : b)));
  const setAnswer = (bi: number, n: number, a: number) =>
    edit(bi, (b) => ({ ...b, items: b.items.map((it) => (it.n === n ? { ...it, a, doubt: false } : it)) }));
  const removeItem = (bi: number, n: number) => edit(bi, (b) => ({ ...b, items: b.items.filter((it) => it.n !== n) }));
  const addItem = (bi: number) => edit(bi, (b) => {
    const last = b.items[b.items.length - 1];
    return { ...b, items: [...b.items, { n: (last?.n ?? 0) + 1, opts: last?.opts ?? 4, a: null, doubt: true }] };
  });

  const save = async (confirm: boolean) => {
    setBusy(true);
    setErr('');
    try {
      const next = structuredClone(book);
      for (const g of next.groups) {
        for (const u of g.units) {
          if (u.id !== unit.id) continue;
          if (confirm) u.test = blocks.map((b) => ({ ...b, items: b.items.map(({ doubt: _d, ...it }) => it) }));
          delete u.testDraft;
        }
      }
      await saveStructure(book.id, next);
      invalidateLibrary();
      onSaved();
    } catch {
      setErr(t('af.error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack" style={{ gap: 12 }}>
      <p className="small muted" style={{ margin: 0 }}>{t('td.intro')}</p>
      <div className={`test-score ${doubt ? '' : 'done'}`}>
        <b>{t('td.count', { n: items.length })}</b>
        <span className="small muted">{doubt ? t('td.toCheck', { n: doubt }) : t('td.allSure')}</span>
      </div>
      {/* the answer pages of the book, to compare with */}
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        <span className="small">{t('td.keyPages')}</span>
        {draft.keyPages.map((p) => (
          <a key={p} href={pageUrl(book.id, p)} target="_blank" rel="noopener" title={t('unit.page', { n: p })}>
            <img src={pageUrl(book.id, p)} alt={t('unit.page', { n: p })} loading="lazy" style={{ width: 64, borderRadius: 4, border: '1px solid var(--border)' }} />
          </a>
        ))}
      </div>
      <label className="row small" style={{ gap: 6 }}>
        <input type="checkbox" checked={onlyDoubt} onChange={(e) => setOnlyDoubt(e.target.checked)} /> {t('td.onlyDoubt')}
      </label>

      {blocks.map((b, bi) => {
        const shown = onlyDoubt ? b.items.filter((it) => it.doubt || !it.a) : b.items;
        if (onlyDoubt && !shown.length) return null;
        return (
          <section key={`${b.title}-${bi}`} className="stack" style={{ gap: 6 }}>
            <div className="row" style={{ gap: 8 }}>
              <h3 style={{ margin: 0 }} className="jp">{b.title}</h3>
              {b.page && <button className="btn sm ghost" onClick={() => onOpenPage(b.page!)}><Icon n="file" /> {t('unit.page', { n: b.page })}</button>}
            </div>
            {shown.map((it) => (
              <div key={it.n} className={`test-row ${it.doubt || !it.a ? 'doubt' : ''}`}>
                <span className="test-n">{it.n}{it.doubt || !it.a ? ' ?' : ''}</span>
                <div className="test-opts">
                  {Array.from({ length: it.opts }, (_, i) => i + 1).map((o) => (
                    <button key={o} className={`test-opt ${it.a === o ? 'right' : ''}`} aria-pressed={it.a === o} onClick={() => setAnswer(bi, it.n, o)}>{o}</button>
                  ))}
                </div>
                <button className="btn sm ghost icon" title={t('td.remove')} aria-label={t('td.remove')} onClick={() => removeItem(bi, it.n)}><Icon n="close" /></button>
              </div>
            ))}
            {!onlyDoubt && <button className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={() => addItem(bi)}>＋ {t('td.add')}</button>}
          </section>
        );
      })}

      {err && <p className="small bad" style={{ margin: 0 }}>{err}</p>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn primary" disabled={busy || items.some((it) => !it.a)} title={items.some((it) => !it.a) ? t('td.needAll') : undefined}
          onClick={() => void save(true)}><Icon n="check" /> {t('td.confirm')}</button>
        <button className="btn danger" disabled={busy} onClick={() => { if (window.confirm(t('td.dropAsk'))) void save(false); }}><Icon n="trash" /> {t('td.drop')}</button>
      </div>
      {items.some((it) => !it.a) && <span className="small muted">{t('td.needAll')}</span>}
    </div>
  );
}
