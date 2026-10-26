import { useCallback } from 'react';
import { useSettings } from '@/store/settings';
import type { Lang, LocalText } from '@/lib/types';
import baseEn, { type TKey as BaseKey } from './locales/en';
import baseJa from './locales/ja';
import baseRu from './locales/ru';
import baseUz from './locales/uz';
import studyEn, { type StudyDict } from './locales/study.en';
import studyJa from './locales/study.ja';
import studyRu from './locales/study.ru';
import studyUz from './locales/study.uz';
import importEn, { type ImportDict } from './locales/import.en';
import importJa from './locales/import.ja';
import importRu from './locales/import.ru';
import importUz from './locales/import.uz';
import vocabEn, { type VocabDict } from './locales/vocab.en';
import vocabJa from './locales/vocab.ja';
import vocabRu from './locales/vocab.ru';
import vocabUz from './locales/vocab.uz';
import audioEn, { type AudioDict } from './locales/audio.en';
import audioJa from './locales/audio.ja';
import audioRu from './locales/audio.ru';
import audioUz from './locales/audio.uz';

export type TKey = BaseKey | keyof StudyDict | keyof ImportDict | keyof VocabDict | keyof AudioDict;
type Dict = Record<TKey, string>;
const en: Dict = { ...baseEn, ...studyEn, ...importEn, ...vocabEn, ...audioEn };
const dicts: Record<Lang, Dict> = {
  en,
  ja: { ...baseJa, ...studyJa, ...importJa, ...vocabJa, ...audioJa },
  ru: { ...baseRu, ...studyRu, ...importRu, ...vocabRu, ...audioRu },
  uz: { ...baseUz, ...studyUz, ...importUz, ...vocabUz, ...audioUz },
};

export function translate(lang: Lang, key: TKey, vars?: Record<string, string | number>): string {
  let s: string = dicts[lang][key] ?? en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
  return s;
}

export function useT() {
  const lang = useSettings((s) => s.uiLang);
  return useCallback((key: TKey, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang]);
}

/** Pick the interface-language version of a multilingual title (falls back to Japanese). */
export function useLocal() {
  const lang = useSettings((s) => s.uiLang);
  return useCallback((t: LocalText) => t[lang] || t.ja, [lang]);
}


/** Pick the translation-language version of a text made of word meanings (section titles of the vocabulary). */
export function useMeaningLocal() {
  const lang = useSettings((s) => s.transLang);
  return useCallback((t: LocalText) => t[lang] || t.en || t.ja, [lang]);
}
