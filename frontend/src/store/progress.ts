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
  /** Give each new id the mark of its old id; the old one becomes "new" (it stops counting anywhere).
   *  Resolves true once the server has it (or at once for a guest), false when it could not be saved. */
  moveMarks: (pairs: [string, string][]) => Promise<boolean>;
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

// Word ids used to be positions in the list ("N1-j0647"); now they are the dictionary entry ("N1-w1464980").
// The server renames old ids of logged-in users; a guest's copy is renamed here (newest mark wins).
const OLD_ID = /^N[1-5]-j\d{4}$/;

async function renameOldIds(items: Items): Promise<Items | null> {
  const old = Object.keys(items).filter((id) => OLD_ID.test(id));
  if (!old.length) return null;
  const to = await api<Record<string, string>>('/progress/legacy-ids', { method: 'POST', body: old, token: null });
  const out: Items = {};
  for (const [id, c] of Object.entries(items)) {
    const nid = OLD_ID.test(id) ? to[id] : id;
    if (nid && (!out[nid] || c.updatedAt > out[nid].updatedAt)) out[nid] = c;
  }
  return out;
}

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

  const renameGuest = () => {
    void renameOldIds(get().items).then((items) => {
      if (items && get().owner === GUEST) { writeJSON(keyFor(GUEST), items); set({ items }); }
    }).catch(() => { /* server unavailable: try again next time */ });
  };
  queueMicrotask(renameGuest);

  return {
    owner: GUEST,
    items: readJSON<Items>(keyFor(GUEST), {}),
    dirty: new Set(),
    get: (id) => get().items[id],
    setStatus: (id, status) => update(id, (c) => ({ ...c, status })),
    moveMarks: async (pairs) => {
      const items = { ...get().items };
      const now = new Date().toISOString();
      for (const [from, to] of pairs) {
        const c = items[from];
        if (!c) continue;
        const have = items[to];
        if (!have || have.status === 'new' || Date.parse(have.updatedAt) < Date.parse(c.updatedAt)) items[to] = { ...c, updatedAt: now };
        items[from] = { status: 'new', correct: 0, wrong: 0, updatedAt: now };
      }
      save(items);
      if (get().owner === GUEST) return true;
      const ids = pairs.flat().filter((id) => items[id]);
      try {
        await api('/progress', { method: 'PUT', body: toServer(items, ids) });
        return true;
      } catch {
        ids.forEach((id) => get().dirty.add(id)); // sent again with the next change
        return false;
      }
    },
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
        // marks changed while this request was on its way must not be lost: for each word the newest one wins
        const items = fromServer(rows);
        const changed: string[] = [];
        for (const [id, c] of Object.entries(get().items)) {
          if (!items[id] || Date.parse(c.updatedAt) > Date.parse(items[id].updatedAt)) { items[id] = c; changed.push(id); }
        }
        writeJSON(keyFor(owner), items);
        removeKey(keyFor(GUEST));
        if (get().owner === owner) {
          set({ items });
          if (changed.length) { changed.forEach((id) => get().dirty.add(id)); void get().flush(); }
        }
      } catch {
        /* offline: keep the local copy, it will be pushed on the next change */
      }
    },
    detachUser: () => {
      clearTimeout(flushTimer);
      set({ owner: GUEST, items: readJSON<Items>(keyFor(GUEST), {}), dirty: new Set() });
      renameGuest();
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
