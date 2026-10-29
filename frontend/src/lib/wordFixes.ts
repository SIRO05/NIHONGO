import { useMemo } from 'react';
import { create } from 'zustand';
import { api, API_BASE, ApiError, getToken } from './api';
import type { TransLang, Word } from './types';

/** Corrections of a word card's text (backend app/routers/words.py) and the user's pictures of words.
 *  target: «dict:<word id>» / «book:<book title>:<n>» (as Word.fix.key). */
export type TextField = 'word' | 'reading' | `tr.${TransLang}` | 'ex.ja' | 'ex.kana' | `ex.${TransLang}`;
export const TEXT_FIELDS: TextField[] = ['word', 'reading', 'tr.ru', 'tr.uz', 'tr.en', 'ex.ja', 'ex.kana', 'ex.ru', 'ex.uz', 'ex.en'];

export interface TextFixRow { id: number; target: string; field: TextField; scope: 'user' | 'global'; value: string; label: string; mine: boolean; created_at: string }
export interface PictureRow { id: number; target: string; url: string }

export const wordTarget = (w: Word) => w.fix?.key ?? `dict:${w.id}`;
const fromApi = (url: string) => (url.startsWith('/api/') ? API_BASE + url.slice(4) : url);

interface State {
  rows: TextFixRow[];
  byTarget: Map<string, Map<TextField, TextFixRow>>; // the one in force: one's own over the one for everyone
  pictures: Map<string, PictureRow>;
  load: (signedIn: boolean) => Promise<void>;
}

function index(rows: TextFixRow[]) {
  const m = new Map<string, Map<TextField, TextFixRow>>();
  const put = (r: TextFixRow) => { if (!m.has(r.target)) m.set(r.target, new Map()); m.get(r.target)!.set(r.field, r); };
  rows.filter((r) => r.scope === 'global').forEach(put);
  rows.filter((r) => r.scope === 'user').forEach(put);
  return m;
}

export const useWordFixes = create<State>((set) => ({
  rows: [],
  byTarget: new Map(),
  pictures: new Map(),
  load: async (signedIn) => {
    const [rows, pics] = await Promise.all([
      api<TextFixRow[]>('/words/fixes').catch(() => []),
      signedIn ? api<PictureRow[]>('/words/pictures').catch(() => []) : Promise.resolve([] as PictureRow[]),
    ]);
    set({ rows, byTarget: index(rows), pictures: new Map(pics.map((p) => [p.target, { ...p, url: fromApi(p.url) }])) });
  },
}));

/** The word with its corrections applied (and the picture the user gave it). */
export function fixedWord(w: Word, fixes: Map<string, Map<TextField, TextFixRow>>, pictures?: Map<string, PictureRow>): Word {
  const t = wordTarget(w);
  const f = fixes.get(t);
  const pic = pictures?.get(t);
  if (!f && !pic) return w;
  const v = (k: TextField) => f?.get(k)?.value;
  const tr = { ...w.tr };
  const ex = { ...w.ex };
  for (const l of ['ru', 'uz', 'en'] as TransLang[]) {
    if (v(`tr.${l}`) !== undefined) tr[l] = v(`tr.${l}`)!;
    if (v(`ex.${l}`) !== undefined) ex[l] = v(`ex.${l}`)!;
  }
  if (v('ex.ja') !== undefined) ex.ja = v('ex.ja')!;
  if (v('ex.kana') !== undefined) ex.kana = v('ex.kana')!;
  // a corrected translation is not a stand-in any more: its «RU / EN» mark goes
  const fb = w.fb?.filter((x) => !f?.has(x.split(':')[0] as TextField));
  return {
    ...w, word: v('word') ?? w.word, reading: v('reading') ?? w.reading, tr, ex, fb,
    hl: v('word') || v('ex.ja') ? undefined : w.hl,
    picture: pic?.url, orig: w,
    // a corrected word or example is read by the voice from its kana, not the old recording
    audio: { ...w.audio, ...(v('reading') || v('word') ? { word: '' } : {}), ...(v('ex.ja') || v('ex.kana') ? { example: '' } : {}) },
  };
}

/** Words as the user should see them: corrections (for everyone + their own) and their pictures. */
export function useFixedWords(words: Word[]): Word[] {
  const fixes = useWordFixes((s) => s.byTarget);
  const pictures = useWordFixes((s) => s.pictures);
  return useMemo(() => (fixes.size || pictures.size ? words.map((w) => fixedWord(w, fixes, pictures)) : words), [words, fixes, pictures]);
}

export async function saveTextFix(w: Word, field: TextField, value: string, scope: 'user' | 'global', flagId?: number) {
  await api('/words/fixes', { method: 'PUT', body: { target: wordTarget(w), field, value, scope, label: w.word, book_id: w.fix?.book ?? '', flag_id: flagId ?? null } });
  await useWordFixes.getState().load(!!getToken());
}
export async function revertTextFix(id: number) {
  await api(`/words/fixes/${id}`, { method: 'DELETE' });
  await useWordFixes.getState().load(!!getToken());
}

/** A picture of the word's meaning (a photo or a drawing): only the user's. */
export async function savePicture(w: Word, blob: Blob) {
  const token = getToken();
  const res = await fetch(`${API_BASE}/words/pictures?target=${encodeURIComponent(wordTarget(w))}`, {
    method: 'PUT', body: blob, headers: { 'Content-Type': blob.type || 'image/png', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new ApiError(res.status, typeof d?.detail === 'string' ? d.detail : res.statusText);
  }
  await useWordFixes.getState().load(true);
}
export async function deletePicture(id: number) {
  await api(`/words/pictures/${id}`, { method: 'DELETE' });
  await useWordFixes.getState().load(true);
}
