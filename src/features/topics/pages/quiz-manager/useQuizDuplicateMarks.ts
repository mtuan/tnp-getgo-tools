import { useEffect, useState } from "react";
import type { ContestMarks } from "../../domain/contest-coverage";

/** A quiz's key in the duplicate marks, as the Contests pages write it. */
export const quizMarkKey = (topicId: string, quizId: string) => `quiz:${topicId}/${quizId}`;

/**
 * The duplicate marks the Contests pages save (sources/contest-duplicates.json), for the quiz lists: which quiz a
 * quiz is marked as a copy of, and removing a mark. Read again when the folder changes, so both pages agree.
 */
export function useQuizDuplicateMarks(folder: string) {
  const [marks, setMarks] = useState<Record<string, ContestMarks>>({});
  useEffect(() => {
    let active = true;
    void window.getgo.readContestDuplicates().then(next => { if (active) setMarks(next); }).catch(() => undefined);
    return () => { active = false; };
  }, [folder]);
  const byItem = new Map(Object.entries(marks).flatMap(([contest, entry]) => entry.duplicates.map(mark => [mark.item, { contest, keep: mark.keep }] as const)));
  return {
    /** The contest and the kept quiz's key, if this quiz is marked as a copy. */
    of: (item: string) => byItem.get(item),
    unmark: async (item: string) => {
      const mark = byItem.get(item);
      if (!mark) return;
      const next = await window.getgo.saveContestDuplicate(mark.contest, item, null);
      setMarks(current => ({ ...current, [mark.contest]: next }));
    },
  };
}
