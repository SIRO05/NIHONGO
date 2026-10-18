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

export type TKey = BaseKey | keyof StudyDict;
type Dict = Record<TKey, string>;
const en: Dict = { ...baseEn, ...studyEn };
const dicts: Record<Lang, Dict> = {
  en,
  ja: { ...baseJa, ...studyJa },
  ru: { ...baseRu, ...studyRu },
  uz: { ...baseUz, ...studyUz },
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

