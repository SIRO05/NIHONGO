import { api, API_BASE, ApiError, getToken } from './api';
import { invalidateLibrary, type Book, type BookSummary } from './books';

/** API of imported textbooks (backend/app/routers/imports.py). */
export interface ImportStatus { ai: boolean; ocr?: boolean; quotaMb: number; usedMb: number; inbox: boolean; inboxPath: string }
export interface InboxFile { name: string; size: number }

export const importStatus = () => api<ImportStatus>('/imports/status');
export const myImports = (all = false) => api<BookSummary[]>(`/imports${all ? '?all=true' : ''}`);
export const createImport = (title: string) => api<{ id: string }>('/imports', { body: { title } });
export const saveStructure = (id: string, book: Book) => api<BookSummary>(`/imports/${id}/book`, { method: 'PUT', body: book });
export const patchImport = (id: string, body: { share?: 'private' | 'class'; status?: 'draft' | 'ready' }) =>
  api<BookSummary>(`/imports/${id}`, { method: 'PATCH', body }).finally(invalidateLibrary);
export const deleteImport = (id: string) => api(`/imports/${id}`, { method: 'DELETE' }).finally(invalidateLibrary);
export const inboxFiles = () => api<InboxFile[]>('/imports/inbox/files');
/** Text recognition of a saved scanned book (server, app/ocr.py): start it, then poll the progress. */
export interface OcrStatus { done: number; total: number; error: string; running: boolean }
export const startOcr = (id: string) => api<OcrStatus>(`/imports/${id}/ocr`, { method: 'POST' });
export const ocrStatus = (id: string) => api<OcrStatus>(`/imports/${id}/ocr`);
/** «🤖 Check the audio»: track kinds + every word / example heard and repaired on the server (speech recognition). */
export interface AudioCheck { state: 'idle' | 'running' | 'done' | 'error'; step?: 'classify' | 'verify' | 'cuts' | 'tests'; log?: string[]; error?: string }
export const startAudioCheck = (id: string) => api<AudioCheck>(`/imports/${id}/check-audio`, { method: 'POST' });
export const audioCheckStatus = (id: string) => api<AudioCheck>(`/imports/${id}/check-audio`);
export const bookFile = <T>(id: string, path: string) => api<T>(`/imports/${id}/files/${path}`);

/** The session cookie lets <img>/<audio> tags load files of imported books (they cannot send the token). */
export function openFileSession() {
  return getToken() ? api('/imports/session', { method: 'POST' }).catch(() => {}) : Promise.resolve();
}
export const closeFileSession = () => api('/imports/session', { method: 'DELETE', token: null }).catch(() => {});

export async function inboxFile(name: string): Promise<File> {
  const r = await fetch(`${API_BASE}/imports/inbox/file?name=${encodeURIComponent(name)}`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!r.ok) throw new ApiError(r.status, r.statusText);
  return new File([await r.blob()], name.split('/').pop()!);
}

/** Upload one file (raw body), with retries — Wi-Fi on phones drops sometimes. */
export async function uploadFile(id: string, path: string, data: Blob, tries = 3): Promise<void> {
  for (let i = 1; ; i++) {
    let res: Response | null = null;
    try {
      res = await fetch(`${API_BASE}/imports/${id}/files/${path}`, { method: 'PUT', body: data, headers: { Authorization: `Bearer ${getToken()}` } });
    } catch { /* network error → retry */ }
    if (res?.ok) return;
    if (res && res.status < 500 && res.status !== 408) {
      const d = await res.json().catch(() => ({}));
      throw new ApiError(res.status, typeof d.detail === 'string' ? d.detail : res.statusText);
    }
    if (i >= tries) throw new ApiError(res?.status ?? 0, res?.statusText || 'Server unavailable');
    await new Promise((r) => setTimeout(r, 1000 * i));
  }
}

export interface AIBook {
  title: string; title_en: string; level: string; category: string; unit_word: string;
  answer_pages: number[]; script_pages: number[];
  groups: { title: string; units: { label: string; title: string; first_page: number; last_page: number; skills: string[]; points: string[]; tracks: string[] }[] }[];
  method: { summary: string; steps: string[]; schedule: string };
  notes: string;
  warnings?: string[]; // what the server's check against the book still found after Claude corrected itself
}
export const analyzeWithAI = (digest: string, images: { page: number; data: string }[], lang: string) =>
  api<AIBook>('/imports/analyze', { body: { digest, images, lang } });
