import { create } from 'zustand';
import { api, API_BASE } from './api';

/** A piece of an imported book's track: what a word / example of a word book plays. */
export interface Clip { src: string; s: number; e: number }

/** What a sound is the sound of — for «⚑ Неверный звук» and its corrections (backend app/routers/audio.py).
 *  key: «dict:<word id>:word», «book:<book title>:<word number>:example» (by the title: it holds for every copy of the
 *  book and after a new import of it); book: the imported book that holds the track (its clips are cut there). */
// book: an imported book (its tracks cut at /imports/…/clip); lib: a book built into the site (/content/clip); own: the
// user owns the book; credit: where the sound comes from when it is not a piece of a track (synthesis, a recording)
export interface SoundFix { key: string; label: string; reading?: string; book?: string; lib?: string; clip?: Clip; own?: boolean; credit?: string; hint?: string } // hint: where it was cut from, said for the user

export interface AudioFixRow {
  id: number; target: string; scope: 'user' | 'global'; kind: 'clip' | 'file'; src: string; start: number; end: number;
  label: string; audio: string | null; mine: boolean; created_at: string;
}

/** The exact piece of a track, cut on the server (a browser seeks only roughly in a long variable-bitrate mp3). */
export const clipUrl = (book: string, c: Clip) => `${API_BASE}/imports/${book}/clip/${c.src}?s=${c.s.toFixed(2)}&e=${c.e.toFixed(2)}`;
/** The piece of the sound's own book: an imported one or one built into the site (null: no book track). */
export const pieceUrl = (fix: Pick<SoundFix, 'book' | 'lib'>, c: Clip) =>
  fix.book ? clipUrl(fix.book, c) : fix.lib ? `${API_BASE}/content/clip/${fix.lib}/${c.src}?s=${c.s.toFixed(2)}&e=${c.e.toFixed(2)}` : null;
/** 83.4 → «1:23» */
export const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
export const audioApiUrl = (path: string) => (path.startsWith('/api/') ? API_BASE + path.slice(4) : path);

interface FixState {
  rows: AudioFixRow[];
  byKey: Map<string, AudioFixRow>; // the one in force: one's own over the one for everyone
  loaded: boolean;
  load: () => Promise<void>;
}

function index(rows: AudioFixRow[]) {
  const m = new Map<string, AudioFixRow>();
  for (const r of rows) if (r.scope === 'global' && !m.has(r.target)) m.set(r.target, r);
  for (const r of rows) if (r.scope === 'user') m.set(r.target, r);
  return m;
}

export const useAudioFixes = create<FixState>((set) => ({
  rows: [],
  byKey: new Map(),
  loaded: false,
  load: async () => {
    try {
      const rows = await api<AudioFixRow[]>('/audio/fixes');
      set({ rows, byKey: index(rows), loaded: true });
    } catch {
      set({ loaded: true }); // a static copy without a server: no corrections
    }
  },
}));

/** The address a corrected sound plays (null: not corrected). */
export function fixedUrl(fix: SoundFix | undefined): string | null {
  if (!fix) return null;
  const r = useAudioFixes.getState().byKey.get(fix.key);
  if (!r) return null;
  if (r.kind === 'file' && r.audio) return audioApiUrl(r.audio);
  if (r.kind === 'clip') return pieceUrl(fix, { src: r.src, s: r.start, e: r.end });
  return null;
}

/** The correction of a sound in force, if any. */
export const fixOf = (fix: SoundFix | undefined) => (fix ? useAudioFixes.getState().byKey.get(fix.key) : undefined);

export interface AudioFlagRow {
  id: number; target: string; book_id: string; label: string; reading: string; sound: string; src: string; start: number;
  end: number; note: string; status: 'open' | 'fixed' | 'rejected'; created_at: string; user: { id: number; name: string };
  field: string; proposed: string; // a text error: the field and the value proposed ('' = the sound)
}

/** «Отправить на рассмотрение»: the admin, the teachers and the book's owner see it in «Исправление ресурсов». */
export const sendFlag = (fix: SoundFix, sound: string, note: string) => api<AudioFlagRow>('/audio/flags', {
  body: { target: fix.key, book_id: fix.book ?? '', label: fix.label, reading: fix.reading ?? '', sound, note,
    src: fix.clip?.src ?? '', start: fix.clip?.s ?? 0, end: fix.clip?.e ?? 0 },
});
export const listFlags = (status: 'open' | 'all' = 'open') => api<AudioFlagRow[]>(`/audio/flags?status=${status}`);
export const sentFlags = () => api<AudioFlagRow[]>('/audio/flags/sent');
export const resolveFlag = (id: number, status: 'open' | 'fixed' | 'rejected') => api<AudioFlagRow>(`/audio/flags/${id}`, { body: { status } });

/** A correction: the clip's bounds on the book's track, or a recording (own / synthesised). For oneself or — the
 *  admin, a teacher, the book's owner — for everyone. */
export async function saveFix(fix: SoundFix, scope: 'user' | 'global', what: { clip?: Clip; audioId?: number }, flagId?: number) {
  const row = await api<AudioFixRow>('/audio/fixes', {
    method: 'PUT',
    body: {
      target: fix.key, scope, kind: what.clip ? 'clip' : 'file', src: what.clip?.src ?? '', start: what.clip?.s ?? 0,
      end: what.clip?.e ?? 0, audio_id: what.audioId ?? null, label: fix.label, book_id: fix.book ?? '', flag_id: flagId ?? null,
    },
  });
  await useAudioFixes.getState().load();
  return row;
}
export async function revertFix(id: number) {
  await api(`/audio/fixes/${id}`, { method: 'DELETE' });
  await useAudioFixes.getState().load();
}
/** «🔎 Найти автоматически»: where the card's text is said on the track near the clip (speech recognition). */
export const findClip = (book: string, c: Clip, text: string, written: string) =>
  api<{ start: number; end: number; score: number; same?: boolean }>('/audio/find', { body: { book_id: book, src: c.src, start: c.s, end: c.e, text, written } });
