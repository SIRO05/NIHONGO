import { useMemo, useState } from 'react';
import { useT } from '@/i18n';
import type { Book, TestBlock, Track, Unit } from '@/lib/books';
import { useStudy, useUnitState } from '@/store/studyState';
import { Icon } from '@/components/Icon';

/**
 * The lesson's test, numbered as in the book (問題1 1, 2, 3 …). The question is read on the book page (left), the
 * answer is chosen here: the chosen option turns green when it is right; when it is wrong it turns red and the right
 * one gets a green frame. The first choice counts (no changing it after seeing the colour). 聴解 questions have their
 * recording (▶). At the end: the result, and «solve the mistakes again». Without a key the questions are self-check.
 */
export function TestPanel({ book, unit, onOpenPage, onPlay }: {
  book: Book; unit: Unit; onOpenPage: (p: number) => void; onPlay: (trackId: string) => void;
}) {
  const t = useT();
  const st = useUnitState(book.id, unit.id);
  const patch = useStudy((s) => s.patchUnit);
  const [onlyWrong, setOnlyWrong] = useState(false);
  const blocks = unit.test ?? [];
  const chosen = st.test ?? {};
  const tracks = useMemo(() => new Set((unit.tracks ?? []).map((x: Track) => x.id)), [unit.tracks]);
  const key = (b: TestBlock, n: number) => `${b.title}-${n}`;

  const all = blocks.flatMap((b) => b.items.map((it) => ({ b, it })));
  const keyed = all.filter(({ it }) => it.a);
  const answered = keyed.filter(({ b, it }) => chosen[key(b, it.n)]);
  const right = answered.filter(({ b, it }) => chosen[key(b, it.n)] === it.a);
  const wrongSet = new Set(answered.filter(({ b, it }) => chosen[key(b, it.n)] !== it.a).map(({ b, it }) => key(b, it.n)));
  const finished = keyed.length > 0 && answered.length === keyed.length;
  const pct = answered.length ? Math.round((right.length / answered.length) * 100) : 0;

  const choose = (b: TestBlock, n: number, o: number) => {
    const k = key(b, n);
    if (chosen[k] && !onlyWrong) return; // the first choice counts
    patch(book.id, unit.id, { test: { ...chosen, [k]: o } });
  };
  const restart = (wrongOnly: boolean) => {
    if (wrongOnly) {
      const next = { ...chosen };
      wrongSet.forEach((k) => delete next[k]);
      patch(book.id, unit.id, { test: next });
      setOnlyWrong(true);
    } else {
      patch(book.id, unit.id, { test: {} });
      setOnlyWrong(false);
    }
  };

  if (!blocks.length) return <div className="empty">{t('test.none')}</div>;
  return (
    <div className="stack test-panel" style={{ gap: 14 }}>
      <p className="small muted" style={{ margin: 0 }}>{keyed.length ? t('test.hint') : t('test.selfHint')}</p>
      {/* the result so far (and at the end) */}
      {keyed.length > 0 && (
        <div className={`test-score ${finished ? 'done' : ''}`}>
          <b>{t('test.score', { c: right.length, t: keyed.length })}</b>
          <span className="small muted">{answered.length ? `${pct}%` : ''} · {t('test.left', { n: keyed.length - answered.length })}</span>
        </div>
      )}
      {blocks.map((b) => {
        const items = onlyWrong ? b.items.filter((it) => wrongSet.has(key(b, it.n)) || !chosen[key(b, it.n)]) : b.items;
        if (!items.length) return null;
        return (
          <section key={b.title} className="stack" style={{ gap: 6 }}>
            <div className="row" style={{ gap: 8 }}>
              <h3 style={{ margin: 0 }} className="jp">{b.title}</h3>
              {b.track && tracks.has(b.track) && <button className="btn sm ghost" onClick={() => onPlay(b.track!)}><Icon n="play" /> {t('test.example')}</button>}
              {b.page && <button className="btn sm ghost" onClick={() => onOpenPage(b.page!)}><Icon n="file" /> {t('unit.page', { n: b.page })}</button>}
            </div>
            {items.map((it) => {
              const mine = chosen[key(b, it.n)];
              return (
                <div key={it.n} className={`test-row ${mine && it.a ? (mine === it.a ? 'ok' : 'bad') : ''}`}>
                  <span className="test-n">{it.label ?? it.n}</span>
                  {it.track && tracks.has(it.track) && (
                    <button className="btn sm icon ghost" onClick={() => onPlay(it.track!)} title={t('test.listen')} aria-label={t('test.listen')}><Icon n="play" /></button>
                  )}
                  {it.text && <span className="jp small test-q">{it.text}</span>}
                  <div className="test-opts">
                    {Array.from({ length: it.opts }, (_, i) => i + 1).map((o) => {
                      const state = !mine || !it.a ? (mine === o ? 'picked' : '')
                        : o === mine ? (o === it.a ? 'right' : 'wrong') : o === it.a ? 'answer' : '';
                      return (
                        <button key={o} className={`test-opt ${state}`} disabled={!!mine && !!it.a && !onlyWrong}
                          onClick={() => choose(b, it.n, o)} aria-pressed={mine === o}>
                          {it.choices?.[o - 1] ? <><b>{o}</b> <span className="jp">{it.choices[o - 1]}</span></> : o}
                        </button>
                      );
                    })}
                  </div>
                  {mine && it.a ? <span className="test-mark" aria-hidden>{mine === it.a ? <Icon n="check" /> : <Icon n="close" />}</span> : null}
                </div>
              );
            })}
          </section>
        );
      })}
      {finished && (
        <div className="card stack test-result" style={{ gap: 8, alignItems: 'center', textAlign: 'center' }}>
          <div style={{ fontSize: 36 }}>{pct >= 80 ? <Icon n="party" /> : pct >= 60 ? <Icon n="thumbsUp" /> : <Icon n="library" />}</div>
          <b style={{ fontSize: 20 }}>{t('test.result', { c: right.length, t: keyed.length, p: pct })}</b>
          <div className="row" style={{ justifyContent: 'center' }}>
            {wrongSet.size > 0 && <button className="btn primary" onClick={() => restart(true)}>↺ {t('test.redoWrong', { n: wrongSet.size })}</button>}
            <button className="btn" onClick={() => restart(false)}>{t('test.restart')}</button>
          </div>
        </div>
      )}
      {!finished && answered.length > 0 && (
        <button className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={() => restart(false)}>{t('test.restart')}</button>
      )}
    </div>
  );
}
