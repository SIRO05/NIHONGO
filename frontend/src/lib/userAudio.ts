import { api, API_BASE, ApiError, getToken } from './api';
import { audioApiUrl } from './audioFixes';

/** A recording of the user's own, kept in the account (backend app/routers/audio.py, «Мои записи»). */
export interface UserAudio { id: number; label: string; mime: string; size: number; created_at: string; url: string }

export const listAudio = () => api<UserAudio[]>('/audio/mine');
export const renameAudio = (id: number, label: string) => api<UserAudio>(`/audio/mine/${id}`, { method: 'PATCH', body: { label } });
/** Removed for good: the file, and the corrections that played it. */
export const deleteAudio = (id: number) => api<{ ok: boolean; fixes_removed: number }>(`/audio/mine/${id}`, { method: 'DELETE' });
export const synthAudio = (text: string, kana: string, label = '') =>
  api<UserAudio & { said: string }>('/audio/synth', { body: { text, kana, label } });
export const audioSrc = (a: Pick<UserAudio, 'url'>) => audioApiUrl(a.url);

/** Upload a file or a recording (the body is the file itself). */
export async function uploadAudio(blob: Blob, label: string): Promise<UserAudio> {
  const token = getToken();
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/audio/mine?label=${encodeURIComponent(label.slice(0, 200))}`, {
      method: 'POST', body: blob,
      headers: { 'Content-Type': blob.type || 'audio/webm', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
  } catch {
    throw new ApiError(0, 'Server unavailable');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, typeof data?.detail === 'string' ? data.detail : res.statusText);
  return data as UserAudio;
}

/** The file of a recording (to share it or save it). */
export async function audioBlob(a: UserAudio): Promise<Blob> {
  const token = getToken();
  const res = await fetch(audioSrc(a), { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: 'include' });
  if (!res.ok) throw new ApiError(res.status, res.statusText);
  return res.blob();
}

const EXT: Record<string, string> = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/wav': 'wav', 'audio/flac': 'flac' };
export const fileName = (a: UserAudio) => `${(a.label || `recording-${a.id}`).replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60)}.${EXT[a.mime] ?? 'webm'}`;

/** To a messenger: the phone's share sheet (Telegram, WhatsApp …) with the file; where there is none (a computer) the
 *  file is saved, to be sent from there. → 'shared' | 'saved' | 'cancelled' */
export async function shareAudio(a: UserAudio): Promise<'shared' | 'saved' | 'cancelled'> {
  const blob = await audioBlob(a);
  const file = new File([blob], fileName(a), { type: a.mime });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: a.label });
      return 'shared';
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') return 'cancelled';
    }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 4000);
  return 'saved';
}
