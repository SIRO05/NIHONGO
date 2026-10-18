import { create } from 'zustand';
import { api } from '@/lib/api';
import { readJSON, removeKey, writeJSON } from '@/lib/storage';
import type { CardStatus } from '@/lib/types';

export interface CardState {
  status: CardStatus;
  correct: number;
  wrong: number;
  updatedAt: string;
}

type Items = Record<string, CardState>;
interface ServerItem { word_id: string; status: CardStatus; correct: number; wrong: number; updated_at: string }

const GUEST = 'guest';
const keyFor = (owner: string) => `nihongo-progress:${owner}`;

interface ProgressState {
  owner: string; // "guest" or the user id
  items: Items;
  dirty: Set<string>;
  get: (id: string) => CardState | undefined;
  setStatus: (id: string, status: CardStatus) => void;
  recordAnswer: (id: string, ok: boolean) => void;
  attachUser: (userId: number) => Promise<void>;
  detachUser: () => void;
  flush: () => Promise<void>;
}

let flushTimer: ReturnType<typeof setTimeout> | undefined;

const toServer = (items: Items, ids: Iterable<string>): ServerItem[] =>
  [...ids].filter((id) => items[id]).map((id) => ({
    word_id: id, status: items[id].status, correct: items[id].correct, wrong: items[id].wrong, updated_at: items[id].updatedAt,
  }));

const fromServer = (rows: ServerItem[]): Items =>
  Object.fromEntries(rows.map((r) => [r.word_id, { status: r.status, correct: r.correct, wrong: r.wrong, updatedAt: r.updated_at }]));

export const useProgress = create<ProgressState>()((set, get) => {
  const save = (items: Items, dirtyId?: string) => {
    const { owner, dirty } = get();
    writeJSON(keyFor(owner), items);
    if (dirtyId && owner !== GUEST) {
      dirty.add(dirtyId);
      clearTimeout(flushTimer);
      flushTimer = setTimeout(() => void get().flush(), 1500);
    }
    set({ items });
  };
  const update = (id: string, fn: (c: CardState) => CardState) => {
    const prev = get().items[id] ?? { status: 'new', correct: 0, wrong: 0, updatedAt: '' };
    save({ ...get().items, [id]: { ...fn(prev), updatedAt: new Date().toISOString() } }, id);
  };

  return {
    owner: GUEST,
    items: readJSON<Items>(keyFor(GUEST), {}),
    dirty: new Set(),
    get: (id) => get().items[id],
    setStatus: (id, status) => update(id, (c) => ({ ...c, status })),
    recordAnswer: (id, ok) =>
      update(id, (c) => ({
        ...c,
        correct: c.correct + (ok ? 1 : 0),
        wrong: c.wrong + (ok ? 0 : 1),
        status: ok ? (c.status === 'new' ? 'learning' : c.status) : 'learning',
      })),

    /** On login: upload the guest's progress, then use the merged server copy. */
    attachUser: async (userId) => {
      const owner = String(userId);
      const guest = readJSON<Items>(keyFor(GUEST), {});
      const cached = readJSON<Items>(keyFor(owner), {});
      set({ owner, items: { ...cached, ...guest }, dirty: new Set() });
      try {
        const merged = { ...cached, ...guest };
        const rows = await api<ServerItem[]>('/progress', { method: 'PUT', body: toServer(merged, Object.keys(merged)) });
        const items = fromServer(rows);
        writeJSON(keyFor(owner), items);
        removeKey(keyFor(GUEST));
        if (get().owner === owner) set({ items });
      } catch {
        /* offline: keep the local copy, it will be pushed on the next change */
      }
    },
    detachUser: () => {
      clearTimeout(flushTimer);
      set({ owner: GUEST, items: readJSON<Items>(keyFor(GUEST), {}), dirty: new Set() });
    },
    flush: async () => {
      const { owner, dirty, items } = get();
      if (owner === GUEST || dirty.size === 0) return;
      const ids = [...dirty];
      dirty.clear();
      try {
        await api('/progress', { method: 'PUT', body: toServer(items, ids) });
      } catch {
        ids.forEach((id) => dirty.add(id));
      }
    },
  };
});

export function sectionStats(items: Items, ids: string[]) {
  let known = 0, learning = 0;
  for (const id of ids) {
    const s = items[id]?.status;
    if (s === 'known') known++;
    else if (s === 'learning') learning++;
  }
  return { known, learning, total: ids.length };
}
