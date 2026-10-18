import { Link, useParams } from 'react-router-dom';
import { useActivity, type Activity } from '@/hooks/studyTimer';
import { useT } from '@/i18n';
import { useLibrary } from '@/lib/books';
import { useLevels } from '@/lib/content';
import { MODULES } from '@/modules/registry';
import { useSettings } from '@/store/settings';
import { GUIDE } from './guideContent';

export function SourcesPage() {
  const t = useT();
  const levels = useLevels();
  const lib = useLibrary();
  useActivity('other');
  return (
    <div className="stack" style={{ maxWidth: 780, gap: 20 }}>
      <h1>{t('sources.title')}</h1>
      <p>{t('sources.text')}</p>
      {(levels.data ?? []).map((lv) => (
        <div key={lv.id} className={`card stack lv-${lv.id}`} style={{ gap: 6 }}>
          <span className="chip">JLPT {lv.id}</span>
          <h3 className="jp">『{lv.book.title}』</h3>
          <div className="muted">{lv.book.title_en}</div>
          <div className="small">{lv.book.author} · {lv.book.publisher}</div>
        </div>
      ))}
      {!levels.data && (
        <div className="card small">
          『はじめての日本語能力試験 N3単語2000』『はじめての日本語能力試験 N2単語2500』 — アークアカデミー (ARC Academy), アスク出版 (Ask Publishing)
        </div>
      )}
      {(lib.data ?? []).map((b) => (
        <div key={b.id} className="card stack" style={{ gap: 4 }}>
          <div className="row" style={{ gap: 6 }}><span className="chip">{b.level}</span>{b.free && <span className="chip good">{t('lib.free')}</span>}</div>
          <h3 className="jp">『{b.title}』</h3>
          <div className="small muted">{b.titleEn} · {b.seriesTitle}</div>
          <div className="small">{b.publisher}</div>
        </div>
      ))}
      <p className="small muted">{t('sources.translations')}</p>
      <a className="btn" href="https://www.ask-books.com/" target="_blank" rel="noreferrer">{t('sources.buy')} ↗</a>
    </div>
  );
}

export function SoonPage() {
  const t = useT();
  const { id } = useParams();
  const m = MODULES.find((x) => x.id === id);
  useActivity((m?.activity ?? 'other') as Activity);
  return (
    <div className="empty stack" style={{ alignItems: 'center' }}>
      <div className="brand-mark" style={{ width: 72, height: 72, fontSize: 40 }}>{m?.icon ?? '…'}</div>
      <h1>{m ? t(m.title) : ''}</h1>
      <p>{m ? t(m.description) : ''}</p>
      <span className="chip gray">{t('module.soon')}</span>
      <Link className="btn" to="/">{t('common.back')}</Link>
    </div>
  );
}

/** /guide — how to use the site (students, teachers, admins). */
export function GuidePage() {
  const t = useT();
  const uiLang = useSettings((s) => s.uiLang);
  useActivity('other');
  const sections = GUIDE[uiLang] ?? GUIDE.en;
  return (
    <div className="stack guide" style={{ maxWidth: 860, gap: 18 }}>
      <h1>{t('nav.guide')}</h1>
      <div className="guide-toc">
        {sections.map((s, i) => <a key={i} className="chip gray" href={`#g${i}`} onClick={(e) => { e.preventDefault(); document.getElementById(`g${i}`)?.scrollIntoView({ behavior: 'smooth' }); }}>{s.icon} {s.title}</a>)}
      </div>
      {sections.map((s, i) => (
        <section key={i} id={`g${i}`} className="card stack" style={{ gap: 10 }}>
          <h2>{s.icon} {s.title}</h2>
          <ul>{s.items.map((x, j) => <li key={j}>{x}</li>)}</ul>
          {s.link && <Link className="btn sm" style={{ alignSelf: 'flex-start' }} to={s.link[0]}>{s.link[1]} →</Link>}
        </section>
      ))}
    </div>
  );
}
