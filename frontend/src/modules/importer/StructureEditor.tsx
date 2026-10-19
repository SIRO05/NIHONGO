import { useState } from 'react';
import { useT, type TKey } from '@/i18n';
import { CATEGORIES, LEVELS, SKILLS, type Book, type BookGroup, type Skill, type Track, type Unit } from '@/lib/books';
import { clock } from '@/lib/format';

/**
 * Editor of a book's structure: title/level/section, groups → lessons → PDF pages, skills, audio per lesson,
 * the authors' tips. Used right after the analysis (import wizard) and later from the book page (owner).
 */
export function StructureEditor({ book, onChange, thumb }: { book: Book; onChange: (b: Book) => void; thumb: (page: number) => string | Promise<string> }) {
  const t = useT();
  const [preview, setPreview] = useState<{ page: number; url: string } | null>(null);
  const n = book.pageCount ?? 9999;
  const set = (patch: Partial<Book>) => onChange({ ...book, ...patch });
  const setGroups = (groups: BookGroup[]) => set({ groups });
  const editUnit = (gi: number, ui: number, patch: Partial<Unit>) =>
    setGroups(book.groups.map((g, i) => (i !== gi ? g : { ...g, units: g.units.map((u, j) => (j === ui ? { ...u, ...patch } : u)) })));
  const units = book.groups.flatMap((g) => g.units);
  const tracks = units.flatMap((u) => (u.tracks ?? []).map((tr) => ({ tr, unit: u.id })));
  const newId = () => { let i = units.length + 1; while (units.some((u) => u.id === `U${String(i).padStart(2, '0')}`)) i++; return `U${String(i).padStart(2, '0')}`; };
  const addUnit = (gi: number, after: number) => {
    const g = book.groups[gi], prev = g.units[after];
    const start = prev ? Math.min(n, prev.pages[1] + 1) : 1;
    const u: Unit = { id: newId(), label: String(units.length + 1), title: '', pages: [start, start], skills: prev?.skills ?? [...book.skills] };
    setGroups(book.groups.map((x, i) => (i === gi ? { ...x, units: [...x.units.slice(0, after + 1), u, ...x.units.slice(after + 1)] } : x)));
  };
  const removeUnit = (gi: number, ui: number) => {
    const u = book.groups[gi].units[ui];
    let groups = book.groups.map((g, i) => (i === gi ? { ...g, units: g.units.filter((_, j) => j !== ui) } : g));
    if (u.tracks?.length) groups = moveTracks(groups, u.tracks, null);
    setGroups(groups.filter((g) => g.units.length));
  };
  const moveGroup = (gi: number, d: number) => {
    const gs = [...book.groups];
    const j = gi + d;
    if (j < 0 || j >= gs.length) return;
    [gs[gi], gs[j]] = [gs[j], gs[gi]];
    setGroups(gs);
  };
  /** Each lesson ends where the next one starts (fixes overlaps and gaps after editing start pages). */
  const alignPages = () => {
    const order = book.groups.flatMap((g, gi) => g.units.map((u, ui) => ({ gi, ui, u }))).filter((x) => x.u.id.startsWith('U'));
    const sorted = [...order].sort((a, b) => a.u.pages[0] - b.u.pages[0]);
    const ends = new Map<string, number>();
    sorted.forEach((x, i) => {
      const next = sorted[i + 1]?.u.pages[0] ?? (book.answerPages?.[0] ?? n + 1);
      ends.set(x.u.id, Math.max(x.u.pages[0], Math.min(n, next - 1)));
    });
    setGroups(book.groups.map((g) => ({ ...g, units: g.units.map((u) => (ends.has(u.id) ? { ...u, pages: [u.pages[0], ends.get(u.id)!] } : u)) })));
  };
  const show = async (p: number) => setPreview({ page: p, url: await thumb(p) });
  const problems = units.filter((u) => u.pages[0] < 1 || u.pages[1] > n || u.pages[1] < u.pages[0]).map((u) => u.label);

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="card editor-meta">
        <label className="field">{t('imp.f.title')}<input className="input jp" value={book.title} onChange={(e) => set({ title: e.target.value })} /></label>
        <label className="field">{t('imp.f.titleEn')}<input className="input" value={book.titleEn} onChange={(e) => set({ titleEn: e.target.value })} /></label>
        <label className="field">JLPT<select className="select" value={book.level} onChange={(e) => set({ level: e.target.value })}>
          {LEVELS.map((l) => <option key={l}>{l}</option>)}</select></label>
        <label className="field">{t('admin.section')}<select className="select" value={book.category} onChange={(e) => set({ category: e.target.value as Book['category'] })}>
          {CATEGORIES.map((c) => <option key={c} value={c}>{t(`cat.${c}` as TKey)}</option>)}</select></label>
        <label className="field">{t('imp.f.publisher')}<input className="input" value={book.publisher} onChange={(e) => set({ publisher: e.target.value })} /></label>
      </div>

      <div className="row">
        <h3 style={{ margin: 0 }}>{t('imp.lessons')} · {units.length}</h3>
        <div className="spacer" />
        <button className="btn sm" onClick={alignPages} title={t('imp.alignHint')}>↕ {t('imp.align')}</button>
        <button className="btn sm" onClick={() => setGroups([...book.groups, { title: t('imp.newGroup'), units: [{ id: newId(), label: String(units.length + 1), title: '', pages: [1, 1], skills: [...book.skills] }] }])}>＋ {t('imp.addGroup')}</button>
      </div>
      {problems.length > 0 && <div className="error-text">⚠ {t('imp.badPages', { list: problems.join(', '), n })}</div>}

      {book.groups.map((g, gi) => (
        <div key={gi} className="card stack editor-group" style={{ gap: 8 }}>
          <div className="row" style={{ gap: 6 }}>
            <input className="input jp" style={{ flex: 1, minWidth: 160, fontWeight: 600 }} value={g.title}
              onChange={(e) => setGroups(book.groups.map((x, i) => (i === gi ? { ...x, title: e.target.value } : x)))} />
            <button className="btn sm icon" onClick={() => moveGroup(gi, -1)} aria-label="up">↑</button>
            <button className="btn sm icon" onClick={() => moveGroup(gi, 1)} aria-label="down">↓</button>
          </div>
          <div className="unit-rows">
            <div className="unit-row head small muted"><span>{t('imp.f.label')}</span><span>{t('imp.f.unitTitle')}</span><span>{t('imp.f.pages')}</span><span>{t('imp.f.skills')}</span><span /></div>
            {g.units.map((u, ui) => (
              <div key={u.id} className="unit-row">
                <input className="input" value={u.label} onChange={(e) => editUnit(gi, ui, { label: e.target.value })} aria-label={t('imp.f.label')} />
                <input className="input jp" value={u.title} onChange={(e) => editUnit(gi, ui, { title: e.target.value })} aria-label={t('imp.f.unitTitle')} />
                <span className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                  <input className="input num" type="number" min={1} max={n} value={u.pages[0]} aria-label="from"
                    onChange={(e) => editUnit(gi, ui, { pages: [Number(e.target.value) || 1, u.pages[1]] })} />–
                  <input className="input num" type="number" min={1} max={n} value={u.pages[1]} aria-label="to"
                    onChange={(e) => editUnit(gi, ui, { pages: [u.pages[0], Number(e.target.value) || 1] })} />
                </span>
                <span className="row" style={{ gap: 3, flexWrap: 'nowrap' }}>
                  {SKILLS.map((s) => (
                    <button key={s} title={t(`nav.${s}` as TKey)} className={`chip skill-toggle ${u.skills.includes(s) ? '' : 'gray off'}`}
                      onClick={() => editUnit(gi, ui, { skills: u.skills.includes(s) ? u.skills.filter((x) => x !== s) : [...u.skills, s] as Skill[] })}>
                      {s === 'grammar' ? '文' : s === 'reading' ? '読' : '聴'}</button>
                  ))}
                  {u.tracks?.length ? <span className="small muted">🎧{u.tracks.length}</span> : null}
                </span>
                <span className="row" style={{ gap: 2, flexWrap: 'nowrap', justifyContent: 'flex-end' }}>
                  <button className="btn sm ghost icon" title={t('imp.preview')} onClick={() => show(u.pages[0])}>👁</button>
                  <button className="btn sm ghost icon" title={t('imp.addAfter')} onClick={() => addUnit(gi, ui)}>＋</button>
                  <button className="btn sm ghost icon danger" title={t('admin.delete')} onClick={() => removeUnit(gi, ui)}>✕</button>
                </span>
              </div>
            ))}
          </div>
        </div>
      ))}

      {tracks.length > 0 && (
        <div className="card stack" style={{ gap: 8 }}>
          <h3 style={{ margin: 0 }}>🎧 {t('imp.audio')} · {tracks.length}</h3>
          <p className="small muted" style={{ margin: 0 }}>{t('imp.audioHint')}</p>
          <div className="track-rows">
            {tracks.map(({ tr, unit }) => (
              <div key={tr.id} className="track-row">
                <b className="small">{tr.id}</b>
                <span className="small muted ellipsis" title={tr.tag}>{tr.tag}</span>
                <span className="small muted">{clock(tr.duration)}{tr.page ? ` · p.${tr.page}` : ''}</span>
                <select className="select inline small" value={unit} onChange={(e) => setGroups(moveTracks(book.groups, [tr], e.target.value))}>
                  {units.map((u) => <option key={u.id} value={u.id}>{u.label} {u.title.slice(0, 24)}</option>)}
                </select>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card stack" style={{ gap: 8 }}>
        <h3 style={{ margin: 0 }}>📖 {t('imp.guide')}</h3>
        <p className="small muted" style={{ margin: 0 }}>{t('imp.guideHint')}</p>
        <textarea className="input jp" rows={4} value={(book.guide?.steps ?? book.guide?.tips ?? []).join('\n')}
          onChange={(e) => {
            const lines = e.target.value.split('\n');
            set({ guide: { ...book.guide, ...(book.guide?.steps ? { steps: lines } : { tips: lines }) } });
          }} />
      </div>

      {preview && (
        <div className="modal-back" onClick={() => setPreview(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="row"><b>{t('unit.page', { n: preview.page })}</b><div className="spacer" />
              <button className="btn sm" disabled={preview.page <= 1} onClick={() => show(preview.page - 1)}>←</button>
              <button className="btn sm" disabled={preview.page >= n} onClick={() => show(preview.page + 1)}>→</button>
              <button className="btn sm" onClick={() => setPreview(null)}>✕</button></div>
            <img src={preview.url} alt="" style={{ width: '100%', borderRadius: 8, border: '1px solid var(--line)', background: '#fff' }} />
          </div>
        </div>
      )}
    </div>
  );
}

/** Move tracks into the unit `to` (null → a separate "Audio" lesson). */
function moveTracks(groups: BookGroup[], list: Track[], to: string | null): BookGroup[] {
  const ids = new Set(list.map((x) => x.id));
  let out = groups.map((g) => ({ ...g, units: g.units.map((u) => ({ ...u, tracks: (u.tracks ?? []).filter((x) => !ids.has(x.id)) })) }));
  if (to === null) {
    if (!out.some((g) => g.units.some((u) => u.id === 'AUDIO'))) out = [...out, { title: '🎧 Audio', units: [{ id: 'AUDIO', label: '🎧', title: 'Audio', pages: [1, 1], skills: ['listening'], tracks: [] }] }];
    to = 'AUDIO';
  }
  return out.map((g) => ({ ...g, units: g.units.map((u) => (u.id === to ? { ...u, tracks: [...(u.tracks ?? []), ...list] } : u)) }))
    .map((g) => ({ ...g, units: g.units.filter((u) => u.id !== 'AUDIO' || u.tracks!.length) })).filter((g) => g.units.length);
}
