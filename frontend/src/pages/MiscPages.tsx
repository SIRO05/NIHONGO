import { Link, useParams } from 'react-router-dom';
import { useActivity, type Activity } from '@/hooks/studyTimer';
import { useT } from '@/i18n';
import { useLibrary } from '@/lib/books';
import { contentSource, useLevels } from '@/lib/content';
import { MODULES } from '@/modules/registry';
import { useSettings } from '@/store/settings';
import { GUIDE } from './guideContent';
import { Icon, IconText } from '@/components/Icon';

// [name, link, what it gives, license] — attribution required by each license
const VOCAB_SOURCES: [string, string, string, string][] = [
  ['JMdict — Electronic Dictionary Research and Development Group (EDRDG)', 'https://www.edrdg.org/edrdg/licence.html',
    'words, readings, English and Russian translations', 'CC BY-SA 4.0'],
  ['JLPT lists — Jonathan Waller, tanos.co.uk', 'https://www.tanos.co.uk/jlpt/', 'which words belong to N5…N1 (unofficial)', 'CC BY'],
  ['yomitan-jlpt-vocab — stephenmk', 'https://github.com/stephenmk/yomitan-jlpt-vocab', 'Waller’s lists matched to JMdict entries', 'CC BY-SA 4.0'],
  ['Tatoeba', 'https://tatoeba.org/', 'example sentences, their translations and the word-to-sentence index (jpn_indices)', 'CC BY 2.0 FR'],
  ['Tatoeba audio', 'https://tatoeba.org/', 'recordings of example sentences, each under its author’s license (shown on the card)', 'CC BY / CC BY-NC'],
  ['Uzbek translations of the examples — this project (tools/example_uz.tsv)', 'https://tatoeba.org/', 'made for this site from the Tatoeba sentences', 'CC BY 2.0 FR'],
  ['VOICEVOX:九州そら, VOICEVOX:WhiteCUL, VOICEVOX:小夜/SAYO, VOICEVOX:剣崎雌雄, VOICEVOX:玄野武宏', 'https://voicevox.hiroshiba.jp/term/',
    'the voices of the word and example audio (九州そら) and of the synthesised JLPT listening questions', 'free use with this credit'],
  ['VOICEVOX engine — Hiroshiba Kazuyuki', 'https://github.com/VOICEVOX/voicevox_engine', 'speech synthesis (offline, on this computer)', 'LGPL-3.0'],
  ['KANJIDIC2 — EDRDG', 'https://www.edrdg.org/wiki/index.php/KANJIDIC_Project', 'kanji readings and meanings (kanji cards of your books)', 'CC BY-SA 4.0'],
  ['KanjiVG — Ulrich Apel', 'https://kanjivg.tagaini.net/', 'strokes and stroke order of the kanji (writing practice)', 'CC BY-SA 3.0'],
  ['RapidOCR / PaddleOCR', 'https://github.com/RapidAI/RapidOCR', 'text recognition of scanned pages of your own books (on this computer)', 'Apache-2.0'],
  ['Open JTalk — Nagoya Institute of Technology', 'https://open-jtalk.sourceforge.net/', 'reading check of the synthesised audio; speech synthesis when VOICEVOX is not installed', 'Modified BSD'],
  ['HTS voice “Mei” — Nagoya Institute of Technology', 'https://www.mmdagent.jp/', 'the voice of the audio made without VOICEVOX (books voiced earlier)', 'CC BY 3.0'],
  ['NAIST-jdic, pyopenjtalk-plus', 'https://github.com/tsukumijima/pyopenjtalk-plus', 'readings and accents for the speech synthesis', 'BSD / MIT'],
];

export function SourcesPage() {
  const t = useT();
  const levels = useLevels();
  const lib = useLibrary();
  useActivity('other');
  return (
    <div className="stack" style={{ maxWidth: 780, gap: 20 }}>
      <h1>{t('sources.title')}</h1>
      {levels.data && contentSource === 'free' ? (
        <div className="card stack" style={{ gap: 8 }}>
          <h3>{t('sources.vocab')} · {levels.data.map((l) => l.id).join(' ')}</h3>
          <p className="small" style={{ margin: 0 }}>{t('sources.vocabText')}</p>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {VOCAB_SOURCES.map(([name, url, what, license]) => (
              <li key={name}><a href={url} target="_blank" rel="noreferrer">{name}</a> — {what}. <b>{license}</b></li>
            ))}
          </ul>
          <p className="small muted" style={{ margin: 0 }}>{t('sources.shareAlike')}</p>
        </div>
      ) : (
        <>
          <p>{t('sources.text')}</p>
          {levels.data && <div className="card small" style={{ borderColor: 'var(--bad)' }}><Icon n="alert" /> {t('sources.privateTango')}</div>}
          {(levels.data ?? []).map((lv) => (
            <div key={lv.id} className={`card stack lv-${lv.id}`} style={{ gap: 6 }}>
              <span className="chip">JLPT {lv.id}</span>
              <h3 className="jp">『{lv.book.title}』</h3>
              <div className="muted">{lv.book.title_en}</div>
              <div className="small">{lv.book.author} · {lv.book.publisher}</div>
            </div>
          ))}
        </>
      )}
      {(lib.data ?? []).map((b) => (
        <div key={b.id} className="card stack" style={{ gap: 4 }}>
          <div className="row" style={{ gap: 6 }}><span className="chip">{b.level}</span>{b.free && <span className="chip good">{t('lib.free')}</span>}</div>
          <h3 className="jp">『{b.title}』</h3>
          <div className="small muted">{b.titleEn} · {b.seriesTitle}</div>
          <div className="small">{b.publisher}</div>
        </div>
      ))}
      {contentSource === 'tango' && levels.data && (
        <>
          <p className="small muted">{t('sources.translations')}</p>
          <a className="btn" href="https://www.ask-books.com/" target="_blank" rel="noreferrer">{t('sources.buy')} ↗</a>
        </>
      )}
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
        {sections.map((s, i) => <a key={i} className="chip gray" href={`#g${i}`} onClick={(e) => { e.preventDefault(); document.getElementById(`g${i}`)?.scrollIntoView({ behavior: 'smooth' }); }}><IconText text={s.icon} /> {s.title}</a>)}
      </div>
      {sections.map((s, i) => (
        <section key={i} id={`g${i}`} className="card stack" style={{ gap: 10 }}>
          <h2><IconText text={s.icon} /> {s.title}</h2>
          <ul>{s.items.map((x, j) => <li key={j}><IconText text={x} /></li>)}</ul>
          {s.link && <Link className="btn sm" style={{ alignSelf: 'flex-start' }} to={s.link[0]}>{s.link[1]} →</Link>}
        </section>
      ))}
    </div>
  );
}
