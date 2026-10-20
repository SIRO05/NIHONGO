import { useEffect, useMemo } from 'react';
import { allUnits, type Book } from '@/lib/books';
import { bookWordId, dictIndex, type DictIndex } from '@/lib/bookWords';
import { useAllWords } from '@/lib/content';
import { useProgress } from '@/store/progress';

/** The dictionary index (all levels), or null while it loads. */
export function useDictIndex(): DictIndex | null {
  const all = useAllWords();
  return useMemo(() => (all.data ? dictIndex(all.data) : all.error ? new Map() : null), [all.data, all.error]);
}

/** Marks made before the book's words shared ids with the dictionary ("my-…-27") move to the shared id, once. */
export function useShareMarks(book: Book | null | undefined, index: DictIndex | null) {
  const items = useProgress((s) => s.items);
  const moveMarks = useProgress((s) => s.moveMarks);
  useEffect(() => {
    if (!book || !index) return;
    const pairs: [string, string][] = [];
    for (const w of allUnits(book).flatMap((u) => u.words ?? [])) {
      const own = `${book.id}-${w.n}`, shared = bookWordId(book.id, w, index);
      if (own !== shared && items[own] && items[own].status !== 'new') pairs.push([own, shared]);
    }
    if (pairs.length) void moveMarks(pairs);
  }, [book, index]); // eslint-disable-line react-hooks/exhaustive-deps
}
