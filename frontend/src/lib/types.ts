export type Lang = 'ja' | 'en' | 'ru' | 'uz';
export type TransLang = 'en' | 'ru' | 'uz';
export type LevelId = 'N3' | 'N2';
export type CardStatus = 'new' | 'learning' | 'known';
export type Role = 'student' | 'teacher' | 'admin';

export type LocalText = Record<Lang, string>;

export interface Word {
  id: string; // "N3-0027"
  level: LevelId;
  num: number; // number in the book
  chapter: number;
  section: number;
  sectionKey: string; // "N3-1-2"
  word: string;
  reading: string;
  hasKanji: boolean;
  tr: Record<TransLang, string>;
  ex: Record<'ja' | TransLang, string>;
  audio: { word: string; example: string };
}

export interface Section {
  n: number;
  key: string;
  title: LocalText;
  track: number;
  count: number;
  range: [number, number];
}

export interface Chapter {
  n: number;
  title: LocalText;
  sections: Section[];
}

export interface Level {
  id: LevelId;
  book: { title: string; title_en: string; author: string; publisher: string };
  count: number;
  chapters: Chapter[];
}

export interface User {
  id: number;
  email: string;
  name: string;
  role: Role;
  is_active: boolean;
  ui_lang: Lang;
  trans_lang: TransLang;
  created_at: string;
}

export interface TimeSummary {
  total: number;
  today: number;
  by_activity: Record<string, number>;
  by_scope: Record<string, { total: number; activities: Record<string, number> }>;
  by_day: { day: string; seconds: number }[];
}

export interface Overview {
  time: TimeSummary;
  progress: Record<string, { known: number; learning: number }>;
  quiz: { quizzes: number; questions: number; correct: number };
}
