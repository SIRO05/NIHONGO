import type { TKey } from '@/i18n';
import type { Activity } from '@/hooks/studyTimer';

/**
 * Study modules shown on the home page. To add a new module (listening, reading, grammar, …):
 *  1. create its pages under src/modules/<id>/ and register the routes in App.tsx,
 *  2. set status to 'ready' and point `path` at the new route,
 *  3. add its activity key to ACTIVITIES in backend/app/models.py so its time is tracked separately.
 */
export interface StudyModule {
  id: string;
  title: TKey;
  description: TKey;
  icon: string;
  path: string;
  activity: Activity;
  status: 'ready' | 'soon';
}

export const MODULES: StudyModule[] = [
  { id: 'kanji', title: 'module.kanji', description: 'module.kanji.desc', icon: '漢', path: '/levels', activity: 'kanji_cards', status: 'ready' },
  { id: 'quiz', title: 'module.quiz', description: 'module.quiz.desc', icon: '問', path: '/levels', activity: 'quiz', status: 'ready' },
  { id: 'grammar', title: 'module.grammar', description: 'module.grammar.desc', icon: '文', path: '/study/grammar', activity: 'grammar', status: 'ready' },
  { id: 'reading', title: 'module.reading', description: 'module.reading.desc', icon: '読', path: '/study/reading', activity: 'reading', status: 'ready' },
  { id: 'listening', title: 'module.listening', description: 'module.listening.desc', icon: '聴', path: '/study/listening', activity: 'listening', status: 'ready' },
];
