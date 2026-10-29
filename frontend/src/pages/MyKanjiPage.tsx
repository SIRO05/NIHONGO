import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { playSound } from '@/components/AudioButton';
import { useActivity, type Activity } from '@/hooks/studyTimer';
import { useRecorder } from '@/hooks/useRecorder';
import { useT } from '@/i18n';
import { ApiError } from '@/lib/api';
import { useWords } from '@/lib/content';
import { ownWord, useOwnCards, type OwnCard, type OwnCardIn } from '@/lib/ownCards';
import type { LevelId, TransLang } from '@/lib/types';
import { audioSrc, listAudio, uploadAudio, type UserAudio } from '@/lib/userAudio';
import { FlashCards } from '@/modules/kanji/FlashCards';
import { Quiz } from '@/modules/kanji/Quiz';
import { WordList } from '@/modules/kanji/WordList';
import { Writing } from '@/modules/kanji/Writing';
import { useAuth } from '@/store/auth';
import { Icon, IconText } from '@/components/Icon';

type Tab = 'manage' | 'cards' | 'list' | 'quiz' | 'write';
const ACTIVITY: Record<Tab, Activity> = { manage: 'other', cards: 'kanji_cards', list: 'kanji_list', quiz: 'quiz', write: 'kanji_writing' };
const LEVELS: LevelId[] = ['N5', 'N4', 'N3', 'N2', 'N1'];
const LANGS: TransLang[] = ['ru', 'uz', 'en'];
const EMPTY: OwnCardIn = { word: '', reading: '', example: '', example_reading: '', tr: {}, example_tr: {}, level: 'N5', audio_id: null };

/**
 * «Мои кандзи»: kanji / word cards the user makes — the kanji (or word), its furigana, an example, translations
 * (ru / uz / en), the level and their own voice. Studied like a dictionary section: cards, list, test, writing.
 * Edited and deleted (after a confirmation) in «Мои карточки». Signed in: kept in the account; a guest: in this
 * browser, moved into the account on signing up.
 */
export function MyKanjiPage() {
  const t = useT();
  const user = useAuth((s) => s.user);
  const { cards, loaded, load, remove } = useOwnCards();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'manage';
  const [level, setLevel] = useState<LevelId | 'all'>('all');
  const [editing, setEditing] = useState<OwnCard | 'new' | null>(null);
  const [confirm, setConfirm] = useState<OwnCard | null>(null);
  const [msg, setMsg] = useState('');
  useActivity(ACTIVITY[tab], 'own');
  useEffect(() => { void load(!!user); }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => cards.filter((c) => level === 'all' || c.level === level), [cards, level]);
  const words = useMemo(() => shown.map(ownWord), [shown]);
  // the test needs wrong answers to choose from: the other cards, and the dictionary's words of the level
  const dict = useWords(level === 'all' ? 'N5' : level);
  const distractors = useMemo(() => [...cards.map(ownWord), ...(dict.data ?? []).slice(0, 300)], [cards, dict.data]);

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div>
        <div className="crumbs"><Link to="/levels">{t('nav.levels')}</Link> / <span>{t('own.title')}</span></div>
        <div className="row" style={{ alignItems: 'flex-end', flexWrap: 'wrap', gap: 10 }}>
          <h1 style={{ margin: 0, flex: 1 }}><Icon n="write" /> {t('own.title')}</h1>
          <button className="btn primary" onClick={() => setEditing('new')}>＋ {t('own.create')}</button>
        </div>
        <p className="muted" style={{ margin: '6px 0 0' }}>{t(user ? 'own.intro' : 'own.introGuest')}</p>
      </div>

      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        {(['all', ...LEVELS] as const).map((l) => (
          <button key={l} className={`chip ${level === l ? '' : 'gray'}`} style={{ cursor: 'pointer', border: 0 }} onClick={() => setLevel(l)}>
            {l === 'all' ? t('own.all') : l} · {l === 'all' ? cards.length : cards.filter((c) => c.level === l).length}
          </button>
        ))}
      </div>

      <div className="tabs" style={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}>
        {(['manage', 'cards', 'list', 'quiz', 'write'] as Tab[]).map((tb) => (
          <button key={tb} className={tab === tb ? 'active' : ''} onClick={() => setParams({ tab: tb }, { replace: true })}>
            {tb === 'manage' ? t('own.manage') : t(`section.${tb}`)}
          </button>
        ))}
      </div>
      {msg && <p className="small good" style={{ margin: 0 }}>{msg}</p>}

      {!loaded ? <div className="muted">…</div> : !shown.length ? (
        <div className="empty">
          <p>{t('own.none')}</p>
          <button className="btn primary" onClick={() => setEditing('new')}>＋ {t('own.create')}</button>
        </div>
      ) : (
        <>
          {tab === 'manage' && (
            <div className="stack" style={{ gap: 8 }}>
              {shown.map((c) => (
                <div key={c.id} className="card row" style={{ gap: 10, padding: 10, flexWrap: 'wrap' }}>
                  <span className="jp" style={{ fontSize: 30, minWidth: 48 }}>{c.word}</span>
                  <div className="stack" style={{ gap: 2, flex: 1, minWidth: 160 }}>
                    <span className="jp muted">{c.reading}</span>
                    <span className="small">{LANGS.map((l) => c.tr[l]).filter(Boolean).join(' · ')}</span>
                    {c.example && <span className="small jp muted">{c.example}</span>}
                  </div>
                  <span className="chip gray small">{c.level}</span>
                  {c.audio && <button className="btn sm" onClick={() => void playSound({ path: ownWord(c, 0).audio.word })}><Icon n="sound" /></button>}
                  <button className="btn sm ghost" onClick={() => setEditing(c)}><Icon n="pencil" /> {t('own.edit')}</button>
                  <button className="btn sm danger" onClick={() => setConfirm(c)}><Icon n="trash" /></button>
                </div>
              ))}
            </div>
          )}
          {tab === 'cards' && <FlashCards words={words} sectionLabel={(w) => [w.level, t('own.title')]} />}
          {tab === 'list' && <WordList words={words} />}
          {tab === 'quiz' && <Quiz words={words} distractors={distractors} scope="own" />}
          {tab === 'write' && <Writing words={words} />}
        </>
      )}

      {editing && <CardEditor card={editing === 'new' ? null : editing} defaultLevel={level === 'all' ? 'N5' : level}
        onClose={() => setEditing(null)} onSaved={(n) => { setEditing(null); setMsg(t(n ? 'own.saved' : 'own.added')); }} />}

      {confirm && (
        <div className="modal-back" onClick={() => setConfirm(null)}>
          <div className="modal stack" style={{ gap: 10, width: 'min(420px, 100%)' }} onClick={(e) => e.stopPropagation()} role="alertdialog" aria-modal>
            <b><Icon n="trash" /> {t('own.confirmTitle')}</b>
            <p style={{ margin: 0 }}><span className="jp">{confirm.word}</span> — {t('own.confirmText')}</p>
            <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
              <button className="btn" onClick={() => setConfirm(null)}>{t('rec.cancel')}</button>
              <button className="btn danger" onClick={() => { const c = confirm; setConfirm(null); void remove(c.id).then(() => setMsg(t('own.deleted'))); }}><Icon n="trash" /> {t('rec.delete')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Making / editing a card: the word, furigana, example (and its reading), translations, level, voice. */
function CardEditor({ card, defaultLevel, onClose, onSaved }: { card: OwnCard | null; defaultLevel: LevelId; onClose: () => void; onSaved: (edited: boolean) => void }) {
  const t = useT();
  const user = useAuth((s) => s.user);
  const save = useOwnCards((s) => s.save);
  const [f, setF] = useState<OwnCardIn>(() => (card ? { ...card } : { ...EMPTY, level: defaultLevel }));
  const [voice, setVoice] = useState<string | null>(card?.audio ?? null);
  const [mine, setMine] = useState<UserAudio[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const rec = useRecorder();
  const set = (patch: Partial<OwnCardIn>) => setF((x) => ({ ...x, ...patch }));
  const useAudio = (a: UserAudio) => { set({ audio_id: a.id }); setVoice(a.url); };
  const upload = async (b: Blob, label: string) => {
    setBusy(true);
    try { useAudio(await uploadAudio(b, label)); } catch (e) { setErr(e instanceof ApiError ? e.message : t('af.error')); } finally { setBusy(false); }
  };

  return (
    <div className="modal-back" onClick={onClose}>
      <form className="modal stack" style={{ gap: 10, width: 'min(560px, 100%)' }} onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (!f.word.trim()) return;
          setBusy(true);
          setErr('');
          save(f, card?.id).then(() => onSaved(!!card)).catch((x) => setErr(x instanceof ApiError ? x.message : t('af.error'))).finally(() => setBusy(false));
        }}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <b>{card ? <><Icon n="pencil" /> {t('own.edit')}</> : <><Icon n="plus" /> {t('own.create')}</>}</b>
          <button type="button" className="btn sm ghost icon" onClick={onClose} aria-label={t('common.close')}><Icon n="close" /></button>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <label className="stack" style={{ gap: 2, flex: '1 1 140px' }}><span className="small">{t('own.word')} *</span>
            <input className="input jp" required maxLength={60} value={f.word} onChange={(e) => set({ word: e.target.value })} style={{ fontSize: 22 }} placeholder="桜" /></label>
          <label className="stack" style={{ gap: 2, flex: '1 1 140px' }}><span className="small">{t('own.reading')}</span>
            <input className="input jp" maxLength={120} value={f.reading} onChange={(e) => set({ reading: e.target.value })} placeholder="さくら" /></label>
          <label className="stack" style={{ gap: 2 }}><span className="small">{t('own.level')}</span>
            <select className="select" value={f.level} onChange={(e) => set({ level: e.target.value as LevelId })}>{LEVELS.map((l) => <option key={l}>{l}</option>)}</select></label>
        </div>
        {LANGS.map((l) => (
          <label key={l} className="row" style={{ gap: 6 }}><span className="small" style={{ width: 28 }}>{l.toUpperCase()}</span>
            <input className="input" style={{ flex: 1 }} maxLength={400} value={f.tr[l] ?? ''} placeholder={t('own.translation')} onChange={(e) => set({ tr: { ...f.tr, [l]: e.target.value } })} /></label>
        ))}
        <label className="stack" style={{ gap: 2 }}><span className="small">{t('own.example')}</span>
          <input className="input jp" maxLength={400} value={f.example} onChange={(e) => set({ example: e.target.value })} placeholder="桜が咲きました。" /></label>
        {f.example && (
          <>
            <label className="stack" style={{ gap: 2 }}><span className="small">{t('own.exampleReading')}</span>
              <input className="input jp" maxLength={600} value={f.example_reading} onChange={(e) => set({ example_reading: e.target.value })} placeholder="さくらがさきました。" /></label>
            {LANGS.map((l) => (
              <label key={l} className="row" style={{ gap: 6 }}><span className="small" style={{ width: 28 }}>{l.toUpperCase()}</span>
                <input className="input" style={{ flex: 1 }} maxLength={400} value={f.example_tr[l] ?? ''} placeholder={t('own.exampleTr')} onChange={(e) => set({ example_tr: { ...f.example_tr, [l]: e.target.value } })} /></label>
            ))}
          </>
        )}

        <div className="stack" style={{ gap: 6 }}>
          <span className="small">{t('own.voice')}</span>
          {!user ? <span className="small muted">{t('own.voiceLogin')}</span> : (
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              {voice && <button type="button" className="btn sm" onClick={() => void playSound({ url: audioSrc({ url: voice }) })}><Icon n="play" /> {t('own.voicePlay')}</button>}
              {rec.supported && (rec.state === 'recording'
                ? <button type="button" className="btn sm danger" onClick={() => void rec.stop().then((b) => b && upload(b, `🎙 ${f.word}`))}><Icon n="stop" /> {t('af.stop')} {rec.seconds}s</button>
                : <button type="button" className="btn sm" disabled={busy} onClick={() => void rec.start()}><Icon n="mic" /> {t('af.record')}</button>)}
              <label className="btn sm" style={{ cursor: 'pointer' }}>⬆ {t('af.upload')}
                <input type="file" accept="audio/*" hidden onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; if (x) void upload(x, `${f.word} · ${x.name}`); }} />
              </label>
              <button type="button" className="btn sm ghost" onClick={() => void listAudio().then(setMine)}><Icon n="folderOpen" /> {t('own.fromMine')}</button>
              {voice && <button type="button" className="btn sm ghost" onClick={() => { set({ audio_id: null }); setVoice(null); }}><Icon n="close" /> {t('own.voiceRemove')}</button>}
            </div>
          )}
          {rec.state === 'denied' && <span className="small bad">{t('af.micDenied')}</span>}
          {mine && (
            <div className="stack card" style={{ gap: 4, padding: 8, maxHeight: 180, overflow: 'auto' }}>
              {!mine.length ? <span className="small muted">{t('rec.none')}</span> : mine.map((a) => (
                <div key={a.id} className="row small" style={{ gap: 6 }}>
                  <button type="button" className="btn sm" onClick={() => void playSound({ url: audioSrc(a) })}><Icon n="play" /></button>
                  <span style={{ flex: 1 }}>{a.label ? <IconText text={a.label} /> : `#${a.id}`}</span>
                  <button type="button" className="btn sm primary" onClick={() => { useAudio(a); setMine(null); }}><Icon n="check" /></button>
                </div>
              ))}
            </div>
          )}
        </div>
        {err && <p className="small bad" style={{ margin: 0 }}>{err}</p>}
        <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>{t('rec.cancel')}</button>
          <button className="btn primary" disabled={busy || !f.word.trim()}><Icon n="check" /> {t('own.save')}</button>
        </div>
      </form>
    </div>
  );
}
