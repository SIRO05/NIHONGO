import { create } from 'zustand';
import { api } from '@/lib/api';
import { newSchedule, review as fsrsReview, type Grade, type Schedule } from '@/lib/fsrs';
import { readJSON, removeKey, writeJSON } from '@/lib/storage';
import type { Skill } from '@/lib/books';

/**
 * Study state of the textbook modules, synced with the server (/api/state) when logged in.
 *   u:<book>:<unit>  → UnitState      progress, method steps, answer sheet, notes, timers
 *   c:<card id>      → Card           spaced-repetition cards (grammar, sentences, mistakes, audio)
 *   last             → LastVisit
 */
export type UnitStatus = 'new' | 'doing' | 'done';
export interface AnswerRow { mine: string; ok?: boolean }
export interface UnitState {
  status: UnitStatus;
  steps: Record<string, boolean>;
  answers: Record<string, AnswerRow>;
  test?: Record<string, number>; // the «Тест» tab: «問題1-3» → the option chosen (the first choice counts)
  notes: string;
  readSeconds: number;
  timerGoal?: number; // minutes, the last goal set in this lesson
  timerLog?: TimerRun[]; // last attempts with the lesson timer
  updatedAt: string;
}
export interface TimerRun { goal: number; spent: number; at: string } // seconds
export type CardType = 'grammar' | 'sentence' | 'mistake' | 'audio';
export interface Card {
  id: string;
  type: CardType;
  front: string;
  back: string;
  example?: string;
  reading?: string; // the front in kana — the device voice reads it without misreading kanji
  ref: { book: string; unit: string; page?: number; track?: string; file?: string; skill?: Skill };
  sched: Schedule;
  created: number;
  updatedAt: string;
}
export interface LastVisit { book: string; unit: string; skill: Skill; at: string }

type Items = Record<string, { value: unknown; updatedAt: string }>;
const GUEST = 'guest';
const keyFor = (owner: string) => `nihongo-study:${owner}`;
const now = () => new Date().toISOString();

export const emptyUnit = (): UnitState => ({ status: 'new', steps: {}, answers: {}, notes: '', readSeconds: 0, updatedAt: '' });

interface StudyStore {
  owner: string;
  items: Items;
  dirty: Set<string>;
  set: (key: string, value: unknown) => void;
  remove: (key: string) => void;
  unit: (book: string, unit: string) => UnitState;
  patchUnit: (book: string, unit: string, patch: Partial<UnitState>) => void;
  cards: () => Card[];
  addCard: (c: Omit<Card, 'id' | 'sched' | 'created' | 'updatedAt'> & { id?: string }) => Card;
  gradeCard: (id: string, g: Grade) => void;
  attachUser: (userId: number) => Promise<void>;
  detachUser: () => void;
  flush: () => Promise<void>;
}

let timer: ReturnType<typeof setTimeout> | undefined;
interface Row { key: string; value: string; updated_at: string }

export const useStudy = create<StudyStore>()((set, get) => {
  const persist = (items: Items, dirtyKey?: string) => {
    const { owner, dirty } = get();
    writeJSON(keyFor(owner), items);
    if (dirtyKey && owner !== GUEST) {
      dirty.add(dirtyKey);
      clearTimeout(timer);
      timer = setTimeout(() => void get().flush(), 1500);
    }
    set({ items });
  };
  return {
    owner: GUEST,
    items: readJSON<Items>(keyFor(GUEST), {}),
    dirty: new Set(),
    set: (key, value) => persist({ ...get().items, [key]: { value, updatedAt: now() } }, key),
    remove: (key) => persist({ ...get().items, [key]: { value: null, updatedAt: now() } }, key),
    unit: (book, unit) => ({ ...emptyUnit(), ...((get().items[`u:${book}:${unit}`]?.value as UnitState) ?? {}) }),
    patchUnit: (book, unit, patch) => {
      const cur = get().unit(book, unit);
      const next = { ...cur, ...patch, updatedAt: now() };
      if (next.status === 'new' && (Object.keys(next.steps).length || Object.keys(next.answers).length || next.notes)) next.status = 'doing';
      get().set(`u:${book}:${unit}`, next);
    },
    cards: () =>
      Object.entries(get().items)
        .filter(([k, v]) => k.startsWith('c:') && v.value)
        .map(([, v]) => v.value as Card),
    addCard: (c) => {
      const id = c.id ?? `${c.type}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const card: Card = { ...c, id, sched: newSchedule(), created: Date.now(), updatedAt: now() };
      get().set(`c:${id}`, card);
      return card;
    },
    gradeCard: (id, g) => {
      const c = get().items[`c:${id}`]?.value as Card | undefined;
      if (!c) return;
      get().set(`c:${id}`, { ...c, sched: fsrsReview(c.sched, g), updatedAt: now() });
    },
    attachUser: async (userId) => {
      const owner = String(userId);
      const guest = readJSON<Items>(keyFor(GUEST), {});
      const cached = readJSON<Items>(keyFor(owner), {});
      const merged = { ...cached, ...guest };
      set({ owner, items: merged, dirty: new Set() });
      try {
        const sent: Row[] = Object.entries(merged).map(([key, v]) => ({ key, value: JSON.stringify(v.value), updated_at: v.updatedAt }));
        for (let i = 0; i < sent.length; i += 1000) await api('/state', { method: 'PUT', body: sent.slice(i, i + 1000) });
        const rows = await api<Row[]>('/state');
        const items: Items = {};
        for (const r of rows) items[r.key] = { value: JSON.parse(r.value), updatedAt: r.updated_at };
        writeJSON(keyFor(owner), items);
        removeKey(keyFor(GUEST));
        if (get().owner === owner) set({ items });
      } catch {
        /* offline — local copy is kept and pushed later */
      }
    },
    detachUser: () => {
      clearTimeout(timer);
      set({ owner: GUEST, items: readJSON<Items>(keyFor(GUEST), {}), dirty: new Set() });
    },
    flush: async () => {
      const { owner, dirty, items } = get();
      if (owner === GUEST || dirty.size === 0) return;
      const keys = [...dirty];
      dirty.clear();
      try {
        await api('/state', {
          method: 'PUT',
          body: keys.filter((k) => items[k]).map((k) => ({ key: k, value: JSON.stringify(items[k].value), updated_at: items[k].updatedAt })),
        });
      } catch {
        keys.forEach((k) => dirty.add(k));
      }
    },
  };
});

/** Cards that are due now (or new), oldest due first. */
export function dueCards(cards: Card[], at = Date.now()) {
  return cards.filter((c) => c.sched.due <= at).sort((a, b) => a.sched.due - b.sched.due);
}

/** Reactive state of one lesson (selects the stored entry, so re-renders only when it changes). */
export function useUnitState(book: string, unit: string): UnitState {
  const raw = useStudy((s) => s.items[`u:${book}:${unit}`]?.value as UnitState | undefined);
  return { ...emptyUnit(), ...(raw ?? {}) };
}
