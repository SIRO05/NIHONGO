export type Lang = 'ja' | 'en' | 'ru' | 'uz';
export type TransLang = 'en' | 'ru' | 'uz';
export type LevelId = 'N5' | 'N4' | 'N3' | 'N2' | 'N1';
export type CardStatus = 'new' | 'learning' | 'known';
export type Role = 'student' | 'teacher' | 'admin';

export type LocalText = Record<Lang, string>;

export interface Word {
  id: string; // "N3-j0027" (free vocabulary) or "N3-0027" (private Tango build)
  level: LevelId;
  num: number; // number in the level
  chapter: number;
  section: number;
  sectionKey: string; // "N3-1-2"
  word: string;
  reading: string;
  hasKanji: boolean;
  tr: Record<TransLang, string>;
  ex: Record<'ja' | TransLang, string> & { kana?: string }; // kana: the example in kana, read exactly by the device voice
  // '' = no file, the device voice reads it; audio/tts/… = speech synthesis, VOICEVOX or Open JTalk (tools/build_tts.py); exampleApprox = read from kanji, unverified
  audio: { word: string; example: string; exampleApprox?: boolean };
  hl?: string; // how the word is written inside the example (conjugated form), for highlighting
  fb?: string[]; // texts shown in another language: "tr.uz:ru" = no Uzbek translation, Russian shown
  src?: { jmdict: number; tatoeba?: number };
  credit?: string; // who recorded the example, license
  amb?: boolean; // this spelling has several readings in JMdict (汚れ よごれ/けがれ): see modules/importer/cards.ts
  orig?: Word; // the card before the corrections (lib/wordFixes.ts)
  picture?: string; // the user's own picture of the meaning (lib/wordFixes.ts)
  // what its sounds are, for «⚑ Неверный звук» (lib/audioFixes.ts): «book:<title>:<n>» of a book's word (dictionary
  // words: «dict:<id>»), the imported book holding the track and the pieces of it played
  fix?: { key: string; book?: string; lib?: string; own?: boolean; word?: { src: string; s: number; e: number }; example?: { src: string; s: number; e: number } };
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
  idPrefix?: string; // word ids are idPrefix + 4 digits; without it "N3-" (old Tango build)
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
