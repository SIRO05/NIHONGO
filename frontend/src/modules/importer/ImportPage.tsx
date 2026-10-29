import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Loading } from '@/components/Loading';
import { useActivity } from '@/hooks/studyTimer';
import { useT, type TKey } from '@/i18n';
import { invalidateLibrary, loadBook, pageUrl, type Book } from '@/lib/books';
import {
  analyzeWithAI, createImport, deleteImport, importStatus, inboxFile, inboxFiles, patchImport, saveStructure, uploadFile,
  type ImportStatus, type InboxFile,
} from '@/lib/imports';
import { useAuth } from '@/store/auth';
import { useSettings } from '@/store/settings';
import { analyze, digest, mergeAI, samplePages, type Report, type Source } from './analyze';
import { analyzeAudio, AUDIO_RE, expandFiles, uniqueIds } from './audio';
import { applyWordList, parseWordList } from './wordlist';
import { AfterImport } from './CardMaker';
import { OldMarks } from './OldMarks';
import { blobToBase64, openPdf, outline, pageText, renderPage, type PdfDoc } from './pdf';
import { StructureEditor } from './StructureEditor';
import { Icon, IconText } from '@/components/Icon';

type Step = 'pick' | 'work' | 'review' | 'save' | 'done';
interface Pdfs { docs: { doc: PdfDoc; from: number; count: number }[]; total: number }
const PAGE_WIDTH = 1100;

/** Page p of the combined book (several PDFs one after another, e.g. tasks + transcript + answers). */
function locate(pdfs: Pdfs, p: number) {
  const d = pdfs.docs.find((x) => p >= x.from && p < x.from + x.count)!;
  return { doc: d.doc, n: p - d.from + 1 };
}

/**
 * /import — the whole import in the browser: pick files (or take them from the inbox folder) → the analyzer reads the
 * book → the teacher checks/corrects the lessons → pages and audio are prepared and saved on this machine.
 */
export function ImportPage() {
  const t = useT();
  const nav = useNavigate();
  const user = useAuth((s) => s.user);
  const lang = useSettings((s) => s.uiLang);
  useActivity('other');
  const [status, setStatus] = useState<ImportStatus | null>(null);
  const [statusErr, setStatusErr] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [inbox, setInbox] = useState<InboxFile[]>([]);
  const [adding, setAdding] = useState(false); // a whole inbox folder is being fetched
  const [owned, setOwned] = useState(false);
  const [useAI, setUseAI] = useState(false); // opt-in: nothing is sent to Anthropic unless the user ticks it
  const [step, setStep] = useState<Step>('pick');
  const [log, setLog] = useState<string[]>([]);
  const [progress, setProgress] = useState<[number, number]>([0, 0]);
  const [error, setError] = useState('');
  const [book, setBook] = useState<Book | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [savedId, setSavedId] = useState('');
  const pdfs = useRef<Pdfs | null>(null);
  const src = useRef<Source | null>(null);
  const audioFiles = useRef<Map<string, File>>(new Map());
  const thumbs = useRef<Map<number, string>>(new Map());

  useEffect(() => {
    if (!user) return;
    importStatus().then((s) => { setStatus(s); if (s.inbox) inboxFiles().then(setInbox).catch(() => {}); },
      (e) => setStatusErr(e.status === 403 ? t('imp.lanOnly') : e.message));
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps
  // leaving the page in the middle of saving would leave a half-saved book
  useEffect(() => {
    if (step !== 'save' && step !== 'work') return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [step]);
  useEffect(() => () => thumbs.current.forEach((u) => URL.revokeObjectURL(u)), []);

  if (!user) return <div className="card empty stack" style={{ alignItems: 'center' }}><p>{t('imp.loginFirst')}</p><Link className="btn primary" to="/login">{t('nav.login')}</Link></div>;

  const say = (s: string) => setLog((l) => [...l, s]);
  const addFiles = async (list: FileList | File[] | null) => {
    if (!list) return;
    try {
      const all = await expandFiles([...list]);
      setFiles((f) => [...f, ...all.filter((x) => /\.(pdf|tsv)$/i.test(x.name) || AUDIO_RE.test(x.name))]);
    } catch { setError(t('imp.zipError')); }
  };
  const pdfList = files.filter((f) => /\.pdf$/i.test(f.name)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const audioList = files.filter((f) => AUDIO_RE.test(f.name)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const wordFile = files.find((f) => /\.tsv$/i.test(f.name)); // word list of a word book (see wordlist.ts)

  const thumb = async (p: number) => {
    if (savedId) return pageUrl(savedId, p);
    if (!thumbs.current.has(p) && pdfs.current) {
      const { doc, n } = locate(pdfs.current, p);
      thumbs.current.set(p, URL.createObjectURL((await renderPage(doc, n, 700)).blob));
    }
    return thumbs.current.get(p) ?? '';
  };

  const run = async () => {
    setStep('work'); setError(''); setLog([]);
    try {
      // 0. the word list first: a broken file stops here, before minutes of work
      const words = wordFile ? parseWordList(await wordFile.text()) : null;
      if (words && !words.rows.length) throw new Error(`${wordFile!.name}: ${t('imp.wordsBad')} (${words.error})`);
      if (words) say(t('imp.log.words', { name: wordFile!.name, n: words.rows.length }) + (words.error ? ` ⚠ ${words.error}` : ''));
      // 1. PDF text and outline
      const docs: Pdfs['docs'] = [];
      let total = 0;
      for (const f of pdfList) {
        say(t('imp.log.open', { name: f.name }));
        const doc = await openPdf(await f.arrayBuffer());
        docs.push({ doc, from: total + 1, count: doc.numPages });
        total += doc.numPages;
      }
      pdfs.current = { docs, total };
      const pages: Source['pages'] = [];
      for (let p = 1; p <= total; p++) {
        const { doc, n } = locate(pdfs.current, p);
        pages.push({ ...(await pageText(doc, n).catch(() => ({ lines: [], body: 0, chars: 0 }))), n: p });
        if (p % 10 === 0 || p === total) setProgress([p, total]);
      }
      const ol = (await Promise.all(docs.map(async (d) => (await outline(d.doc)).map((o) => ({ ...o, page: o.page + d.from - 1 }))))).flat();
      const meta = await docs[0].doc.getMetadata().catch(() => null);
      const first = await docs[0].doc.getPage(Math.min(3, docs[0].count));
      const vp = first.getViewport({ scale: 1 });
      say(t('imp.log.text', { n: total, chars: pages.reduce((a, p) => a + p.chars, 0) }));

      // 2. audio: phrases between pauses
      const ids = uniqueIds(audioList.map((f) => f.name));
      const audio: Source['audio'] = [];
      audioFiles.current.clear();
      for (let i = 0; i < audioList.length; i++) {
        setProgress([i, audioList.length]);
        const f = audioList[i], ext = (/\.[^.]+$/.exec(f.name)?.[0] ?? '.mp3').toLowerCase();
        const a = await analyzeAudio(f).catch(() => ({ duration: 0, segments: [] as [number, number][] }));
        audio.push({ id: ids[i], name: f.name, file: `a/${ids[i]}${ext}`, ...a });
        audioFiles.current.set(ids[i], f);
      }
      if (audioList.length) say(t('imp.log.audio', { n: audioList.length }));

      // 3. structure
      const title = (meta?.info as { Title?: string } | undefined)?.Title?.trim();
      const source: Source = { fileName: pdfList[0].name, pageCount: total, pageRatio: vp.height / vp.width, pages, outline: ol, title: title && !/^untitled|microsoft|\.(docx?|indd)$/i.test(title) ? title : undefined, audio };
      src.current = source;
      let res = analyze(source);
      if (!words) say(t(`imp.log.method.${res.report.method}` as TKey, { n: res.report.units })); // with a list its lessons are used
      if (words) {
        res = applyWordList(res, words.rows, source);
        say(t('imp.log.method.words', { n: res.report.units, w: res.report.words ?? 0 }));
      } else if (res.report.scanned) say(t('imp.log.scanned'));
      if (status?.ai && useAI && res.report.method !== 'words') { // the word list already gives the lessons
        say(t('imp.log.ai'));
        try {
          const images = res.report.scanned
            ? await Promise.all(samplePages(total).map(async (p) => {
              const { doc, n } = locate(pdfs.current!, p);
              return { page: p, data: await blobToBase64((await renderPage(doc, n, 640, 'image/jpeg')).blob) };
            }))
            : [];
          const merged = mergeAI(res.book, await analyzeWithAI(digest(source, res.book), images, lang), source);
          res = { book: merged.book, report: { ...res.report, ...merged.report } };
          say(t('imp.log.aiDone', { n: res.report.units }));
        } catch (e) {
          say(`⚠ ${t('imp.log.aiFail')}: ${(e as Error).message}`);
        }
      }
      setBook(res.book); setReport(res.report); setStep('review');
    } catch (e) {
      setError(`${t('imp.readError')}: ${(e as Error).message}`); setStep('pick');
    }
  };

  const save = async () => {
    if (!book || !pdfs.current || !src.current) return;
    setStep('save'); setError(''); setLog([]);
    const total = pdfs.current.total;
    let id = '';
    try {
      id = (await createImport(book.title)).id;
      // pages: rendered one by one (memory on phones), uploaded in parallel
      const inflight = new Set<Promise<void>>();
      for (let p = 1; p <= total; p++) {
        const { doc, n } = locate(pdfs.current, p);
        const { blob } = await renderPage(doc, n, PAGE_WIDTH);
        const up = uploadFile(id, `p/${String(p).padStart(4, '0')}.webp`, blob).finally(() => inflight.delete(up));
        inflight.add(up);
        if (inflight.size >= 3) await Promise.race(inflight);
        setProgress([p, total]);
      }
      await Promise.all(inflight);
      say(t('imp.log.pagesSaved', { n: total }));
      const tracks = book.groups.flatMap((g) => g.units).flatMap((u) => u.tracks ?? []);
      for (let i = 0; i < tracks.length; i++) {
        setProgress([i, tracks.length]);
        const f = audioFiles.current.get(tracks[i].id);
        if (f) await uploadFile(id, tracks[i].file, f);
      }
      if (tracks.length) say(t('imp.log.audioSaved', { n: tracks.length }));
      const text = src.current.pages.map((p) => p.lines.map((l) => l.text).join('\n'));
      await uploadFile(id, 'text.json', new Blob([JSON.stringify(text)], { type: 'application/json' }));
      await saveStructure(id, { ...book, id, pageCount: total });
      await patchImport(id, { status: 'ready' });
      invalidateLibrary();
      setSavedId(id); setStep('done');
    } catch (e) {
      if (id) await deleteImport(id).catch(() => {});
      setError(`${t('imp.saveError')}: ${(e as Error).message}`); setStep('review');
    }
  };

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="crumbs"><Link to="/library">{t('nav.library')}</Link> / <span>{t('imp.title')}</span></div>
      <h1><Icon n="download" /> {t('imp.title')}</h1>
      <ol className="wizard-steps">
        {(['pick', 'work', 'review', 'save'] as Step[]).map((s, i) => (
          <li key={s} className={step === s || (step === 'done' && s === 'save') ? 'active' : ''}><span>{i + 1}</span>{t(`imp.step.${s}` as TKey)}</li>
        ))}
      </ol>
      {statusErr && <div className="notice"><span style={{ fontSize: 22 }}><Icon n="lock" /></span><span>{statusErr}</span></div>}
      {error && <div className="error-text" role="alert">{error}</div>}

      {step === 'pick' && !statusErr && (
        <>
          <div className="notice"><span style={{ fontSize: 22 }}>⚖️</span><span className="small">{t('imp.legal')}</span></div>
          <label className="dropzone" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void addFiles(e.dataTransfer.files); }}>
            <input type="file" multiple accept=".pdf,.zip,.tsv,audio/*,.mp3,.m4a,.wav,.ogg" onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }} />
            <span style={{ fontSize: 34 }}><Icon n="file" /><Icon n="headphones" /></span>
            <b>{t('imp.drop')}</b>
            <span className="small muted">{t('imp.dropHint')}</span>
          </label>
          <label className="btn sm" style={{ alignSelf: 'flex-start' }}>
            <Icon n="folder" /> {t('imp.pickFolder')}
            <input type="file" hidden multiple {...{ webkitdirectory: '' }} onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }} />
          </label>
          {status?.inbox && (
            <div className="card stack" style={{ gap: 8 }}>
              <h3 style={{ margin: 0 }}><Icon n="folderOpen" /> {t('imp.inbox')}</h3>
              <p className="small muted" style={{ margin: 0 }}>{t('imp.inboxHint', { path: status.inboxPath })}</p>
              {inbox.length === 0 ? <span className="small muted">{t('imp.inboxEmpty')}</span> : (
                <div className="stack" style={{ gap: 4 }}>
                  {[...new Set(inbox.map((f) => f.name.split('/').slice(0, -1).join('/')).filter(Boolean))].map((dir) => {
                    const list = inbox.filter((f) => f.name.startsWith(`${dir}/`));
                    return (
                      <button key={`dir:${dir}`} className="btn sm" style={{ justifyContent: 'flex-start' }} disabled={adding}
                        onClick={async () => {
                          setAdding(true);
                          try { await addFiles(await Promise.all(list.map((f) => inboxFile(f.name)))); } catch (e) { setError((e as Error).message); }
                          setAdding(false);
                        }}>
                        <Icon n="folder" /> ＋ {t('imp.inboxFolder', { name: dir, n: list.length })}
                      </button>
                    );
                  })}
                  {inbox.map((f) => (
                    <button key={f.name} className="btn sm ghost" style={{ justifyContent: 'flex-start' }}
                      onClick={async () => { try { await addFiles([await inboxFile(f.name)]); } catch (e) { setError((e as Error).message); } }}>
                      ＋ {f.name} <span className="muted">· {(f.size / 2 ** 20).toFixed(1)} MB</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {files.length > 0 && (
            <div className="card stack" style={{ gap: 6 }}>
              <div className="row"><b>{t('imp.selected')}</b><div className="spacer" /><button className="btn sm ghost" onClick={() => setFiles([])}>{t('imp.clear')}</button></div>
              {pdfList.map((f) => <div key={f.name} className="small"><Icon n="file" /> {f.name} <span className="muted">· {(f.size / 2 ** 20).toFixed(1)} MB</span></div>)}
              {audioList.length > 0 && <div className="small"><Icon n="headphones" /> {t('imp.audioFiles', { n: audioList.length })}: <span className="muted">{audioList.slice(0, 6).map((f) => f.name).join(', ')}{audioList.length > 6 ? '…' : ''}</span></div>}
              {wordFile && <div className="small"><Icon n="file" /> {t('imp.wordsFile')}: <span className="muted">{wordFile.name}</span></div>}
              {pdfList.length === 0 && <div className="error-text">{t('imp.needPdf')}</div>}
              {pdfList.length > 1 && <div className="small muted">{t('imp.manyPdf')}</div>}
            </div>
          )}
          {status?.ai ? (
            <label className="row small"><input type="checkbox" checked={useAI} onChange={(e) => setUseAI(e.target.checked)} /> <Icon n="sparkles" /> {t('imp.useAI')}</label>
          ) : status && <p className="small muted" style={{ margin: 0 }}><Icon n="idea" /> {t('imp.noAI')}</p>}
          <label className="row small"><input type="checkbox" checked={owned} onChange={(e) => setOwned(e.target.checked)} /> {t('imp.own')}</label>
          {status && <p className="small muted" style={{ margin: 0 }}>{t('imp.quota', { used: status.usedMb, max: status.quotaMb })}</p>}
          <button className="btn primary" style={{ alignSelf: 'flex-start' }} disabled={!owned || pdfList.length === 0} onClick={run}><Icon n="search" /> {t('imp.analyze')}</button>
        </>
      )}

      {(step === 'work' || step === 'save') && (
        <div className="card stack" style={{ gap: 10 }}>
          <b>{step === 'work' ? t('imp.working') : t('imp.saving')}</b>
          <div className="bar"><span className="known" style={{ width: `${progress[1] ? (progress[0] / progress[1]) * 100 : 5}%` }} /></div>
          <span className="small muted">{progress[0]} / {progress[1]}</span>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{log.map((l, i) => <li key={i}>{l}</li>)}</ul>
          <p className="small muted" style={{ margin: 0 }}>{t('imp.keepOpen')}</p>
        </div>
      )}

      {step === 'review' && book && report && (
        <>
          <div className="card stack" style={{ gap: 6 }}>
            <b><Icon n="done" /> {t('imp.found', { n: report.units, method: t(`imp.method.${report.method}` as TKey) })}</b>
            {report.tracks > 0 && <span className="small"><Icon n="headphones" /> {t('imp.tracksFound', { a: report.tracksPlaced, n: report.tracks })}</span>}
            {report.answerPages && <span className="small"><Icon n="key" /> {t('answers.openKey', { a: report.answerPages[0], b: report.answerPages[1] })}</span>}
            {book.guide?.pages && <span className="small"><Icon n="book" /> {t('imp.guideFound', { a: book.guide.pages[0], b: book.guide.pages[1] })}</span>}
            {report.scanned && <span className="small" style={{ color: 'var(--warn)' }}><Icon n="alert" /> <IconText text={t('imp.scannedHint')} /></span>}
            {!!report.words && <span className="small"><Icon n="file" /> {t('imp.wordsPlaced', { n: report.words })}</span>}
            {report.aiNotes && <span className="small muted"><Icon n="sparkles" /> {report.aiNotes}</span>}
            {!!report.aiWarnings?.length && (
              <div className="small" style={{ color: 'var(--warn)' }}><Icon n="alert" /> {t('imp.aiWarnings')}
                <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{report.aiWarnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
              </div>
            )}
            <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>{log.map((l, i) => <li key={i}>{l}</li>)}</ul>
            <p className="small" style={{ margin: 0 }}><IconText text={t('imp.checkHint')} /></p>
          </div>
          <StructureEditor book={book} onChange={setBook} thumb={thumb} />
          <div className="row sticky-actions">
            <button className="btn" onClick={() => setStep('pick')}>← {t('imp.back')}</button>
            <div className="spacer" />
            <button className="btn primary" onClick={save}><Icon n="save" /> {t('imp.save')}</button>
          </div>
        </>
      )}

      {step === 'done' && (
        <div className="card stack" style={{ gap: 12, alignItems: 'flex-start' }}>
          <h2><Icon n="party" /> {t('imp.done')}</h2>
          <p className="muted" style={{ margin: 0 }}>{t('imp.doneHint')}</p>
          {book && <OldMarks bookId={savedId} book={book} />}
          {book && report && <AfterImport bookId={savedId} book={book} scanned={report.scanned && report.method !== 'words'} />}
          <div className="row">
            <button className="btn primary" onClick={() => nav(`/book/${savedId}`)}>{t('imp.open')}</button>
            <button className="btn" onClick={() => { setFiles([]); setBook(null); setSavedId(''); setOwned(false); setStep('pick'); }}>＋ {t('imp.another')}</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** /import/edit/:bookId — the owner corrects the structure of an imported book later. */
export function EditImportPage() {
  const { bookId = '' } = useParams();
  const t = useT();
  const nav = useNavigate();
  const [book, setBook] = useState<Book | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useActivity('other');
  useEffect(() => { invalidateLibrary(); loadBook(bookId).then(setBook, () => setErr('404')); }, [bookId]);
  if (!book) return <Loading error={!!err} />;
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="crumbs"><Link to={`/book/${bookId}`}><span className="jp">{book.title}</span></Link> / <span>{t('imp.edit')}</span></div>
      <h1><Icon n="pencil" /> {t('imp.edit')}</h1>
      {err && <div className="error-text">{err}</div>}
      <StructureEditor book={book} onChange={setBook} thumb={(p) => pageUrl(bookId, p)} />
      <div className="row sticky-actions">
        <button className="btn ghost danger" onClick={async () => {
          if (!confirm(t('imp.confirmDelete'))) return;
          await deleteImport(bookId); nav('/library');
        }}><Icon n="trash" /> {t('admin.delete')}</button>
        <div className="spacer" />
        <button className="btn primary" disabled={busy} onClick={async () => {
          setBusy(true);
          try {
            const { share, status, mine, owner, ...clean } = book; // eslint-disable-line @typescript-eslint/no-unused-vars
            await saveStructure(bookId, clean); invalidateLibrary(); nav(`/book/${bookId}`);
          } catch (e) { setErr((e as Error).message); setBusy(false); }
        }}><Icon n="save" /> {t('imp.saveChanges')}</button>
      </div>
    </div>
  );
}
