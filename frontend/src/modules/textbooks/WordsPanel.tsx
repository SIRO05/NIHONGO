import { useMemo, useState } from 'react';
import { useT } from '@/i18n';
import { allUnits, type Book, type Unit } from '@/lib/books';
import { bookWords } from '@/lib/bookWords';
import { FlashCards } from '@/modules/kanji/FlashCards';
import { Quiz } from '@/modules/kanji/Quiz';
import { WordList } from '@/modules/kanji/WordList';
import { Loading } from '@/components/Loading';
import { useDictIndex, useShareMarks } from './wordbook';
import { Writing } from '@/modules/kanji/Writing';

type Mode = 'cards' | 'list' | 'quiz' | 'write';

/** The lesson's words (word books): the dictionary's cards, list and test, with the book's own audio. A word that is
 *  also in the dictionary has the dictionary's id, so «знаю/учу» is the same here and in «Словарь». */
export function WordsPanel({ book, unit }: { book: Book; unit: Unit }) {
  const t = useT();
  const [mode, setMode] = useState<Mode>('cards');
  const index = useDictIndex();
  useShareMarks(book, index);
  const words = useMemo(() => (index ? bookWords(book, unit, index) : []), [book, unit, index]);
  const others = useMemo(() => (index ? allUnits(book).flatMap((u) => bookWords(book, u, index)) : []), [book, index]); // wrong answers for the test
  if (!index) return <Loading />;
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="tabs">
        {(['cards', 'list', 'quiz', 'write'] as Mode[]).map((m) => (
          <button key={m} className={mode === m ? 'active' : ''} onClick={() => setMode(m)}>{t(`section.${m}`)}</button>
        ))}
      </div>
      {mode === 'cards' && <FlashCards words={words} sectionLabel={() => [unit.label, unit.title]} />}
      {mode === 'list' && <WordList words={words} />}
      {mode === 'quiz' && <Quiz words={words} distractors={others} scope={`${book.id}:${unit.id}`.slice(0, 30)} />}
      {mode === 'write' && <Writing words={words} />}
    </div>
  );
}
