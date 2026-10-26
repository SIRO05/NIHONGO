import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { safeStorage } from '@/lib/storage';
import type { Lang, TransLang } from '@/lib/types';

export type Theme = 'system' | 'light' | 'dark';

function detectLang(): Lang {
  const l = (typeof navigator !== 'undefined' ? navigator.language : 'ru').slice(0, 2);
  return (['ja', 'en', 'ru', 'uz'] as const).includes(l as Lang) ? (l as Lang) : 'ru';
}

interface SettingsState {
  uiLang: Lang; // language of the interface
  transLang: TransLang; // language of word translations (independent of the interface)
  theme: Theme;
  autoplay: boolean; // play word audio when a card is flipped
  cardFront: 'word' | 'translation';
  uiScale: number; // size of the page content: 0.85 … 1.5 (1 = 100 %)
  timerSound: boolean; // lesson timer rings when the goal time is reached
  timerRepeat: boolean; // …and reminds every minute after that
  voiceURI: string; // chosen Japanese voice of the device ('' = the best one found)
  speechRate: number; // 0.6 … 1.2
  // the next track of a lesson starts by itself when one ends (as in the JLPT listening): per kind of book
  autoNext: { exam: boolean; book: boolean };
  // study time: 'auto' counts by itself on study pages; 'manual' only after ▶ Старт on the ⏱ clock in the top bar
  timerMode: 'auto' | 'manual';
  set: (patch: Partial<Omit<SettingsState, 'set'>>) => void;
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      uiLang: detectLang(),
      transLang: detectLang() === 'uz' ? 'uz' : detectLang() === 'en' || detectLang() === 'ja' ? 'en' : 'ru',
      theme: 'system',
      autoplay: false,
      cardFront: 'word',
      uiScale: 1,
      timerSound: true,
      timerRepeat: false,
      voiceURI: '',
      speechRate: 0.9,
      autoNext: { exam: true, book: false },
      timerMode: 'auto',
      set: (patch) => set(patch),
    }),
    { name: 'nihongo-settings', storage: createJSONStorage(() => safeStorage) },
  ),
);
