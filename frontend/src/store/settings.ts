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
      set: (patch) => set(patch),
    }),
    { name: 'nihongo-settings', storage: createJSONStorage(() => safeStorage) },
  ),
);
