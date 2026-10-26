import { create } from 'zustand';
import { api } from './api';
import { audioApiUrl } from './audioFixes';
import { readJSON, writeJSON } from './storage';
import type { LevelId, TransLang, Word } from './types';

/** A kanji / word card the user made («Словарь → Мои кандзи»; backend app/routers/cards.py). Signed in: kept in the
 *  account; a guest: in this browser, brought into the account on signing up / in. The voice (a recording of one's
 *  own) needs an account. */
export interface OwnCard {
  id: number; // a guest's cards: negative numbers
  word: string; reading: string; example: string; example_reading: string;
  tr: Partial<Record<TransLang, string>>; example_tr: Partial<Record<TransLang, string>>;
  level: LevelId; audio: string | null; audio_id: number | null;
}
export type OwnCardIn = Omit<OwnCard, 'id' | 'audio'>;

const KEY = 'nihongo-own-cards';
const local = () => readJSON<OwnCard[]>(KEY, []);
const LANGS: TransLang[] = ['ru', 'uz', 'en'];

interface State {
  cards: OwnCard[];
  loaded: boolean;
  signedIn: boolean;
  load: (signedIn: boolean) => Promise<void>;
  save: (data: OwnCardIn, id?: number) => Promise<OwnCard>;
  remove: (id: number) => Promise<void>;
  /** After signing up / in: a guest's cards go to the account (and leave the browser). */
  moveGuestCards: () => Promise<number>;
}

export const useOwnCards = create<State>((set, get) => ({
  cards: [],
  loaded: false,
  signedIn: false,
  load: async (signedIn) => {
    if (!signedIn) { set({ cards: local(), loaded: true, signedIn }); return; }
    try {
      set({ cards: await api<OwnCard[]>('/cards/own'), loaded: true, signedIn });
    } catch {
      set({ cards: [], loaded: true, signedIn });
    }
  },
  save: async (data, id) => {
    if (get().signedIn) {
      const c = await api<OwnCard>(id ? `/cards/own/${id}` : '/cards/own', { method: id ? 'PUT' : 'POST', body: data });
      set({ cards: id ? get().cards.map((x) => (x.id === id ? c : x)) : [...get().cards, c] });
      return c;
    }
    const c: OwnCard = { ...data, audio_id: null, audio: null, id: id ?? Math.min(0, ...get().cards.map((x) => x.id)) - 1 };
    const cards = id ? get().cards.map((x) => (x.id === id ? c : x)) : [...get().cards, c];
    writeJSON(KEY, cards);
    set({ cards });
    return c;
  },
  remove: async (id) => {
    if (get().signedIn) await api(`/cards/own/${id}`, { method: 'DELETE' });
    const cards = get().cards.filter((x) => x.id !== id);
    if (!get().signedIn) writeJSON(KEY, cards);
    set({ cards });
  },
  moveGuestCards: async () => {
    const guest = local();
    if (!guest.length) return 0;
    await api('/cards/own/import', { body: guest.map(({ id: _id, audio: _a, ...c }) => ({ ...c, audio_id: null })) });
    writeJSON(KEY, []);
    return guest.length;
  },
}));

/** An own card as a dictionary word: the dictionary's cards, list, test and writing work for it unchanged.
 *  Progress ids «own-<n>». No file → the device voice reads the furigana. */
export function ownWord(c: OwnCard, i: number): Word {
  const pick = (t: Partial<Record<TransLang, string>>) => Object.fromEntries(LANGS.map((l) => [l, t[l] || LANGS.map((x) => t[x]).find(Boolean) || ''])) as Record<TransLang, string>;
  return {
    id: `own-${c.id}`, level: c.level, num: i + 1, chapter: 0, section: 0, sectionKey: 'own',
    word: c.word, reading: c.reading || c.word, hasKanji: /[一-鿿々]/.test(c.word), tr: pick(c.tr),
    ex: { ja: c.example, ...pick(c.example_tr), ...(c.example_reading ? { kana: c.example_reading } : {}) },
    audio: { word: c.audio ? audioApiUrl(c.audio) : '', example: '' },
    hl: c.example.includes(c.word) ? c.word : undefined,
  };
}
