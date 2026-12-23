import { contestLevels } from "../../topics/domain/contest-source-candidates.js";
import { contestRounds, includedRound, normalizeRound, sortRounds } from "../../topics/domain/contest-rounds.js";

/**
 * Values someone added by hand for source files' facts, offered in every source site's dropdowns. Contests stand on
 * their own; grades, rounds and regions belong to a contest ("" for files of no contest).
 */
export interface SourceFileVocabulary {
  contests: string[];
  /** Types named by hand ("Đề minh họa"), beside the fixed ones. */
  types: string[];
  levels: Record<string, string[]>;
  rounds: Record<string, string[]>;
  regions: Record<string, string[]>;
}

/** The facts whose values can be added: a contest, a type, or a contest's grade, round or region. */
export type VocabularyFact = "contest" | "kind" | "level" | "round" | "region";

export const emptyVocabulary = (): SourceFileVocabulary => ({ contests: [], types: [], levels: {}, rounds: {}, regions: {} });

const sorted = (values: Iterable<string>) => [...new Set(values)].filter(Boolean).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
const contestKey = (contest: string | undefined) => (contest ?? "").trim().toUpperCase();
const lists = { level: "levels", round: "rounds", region: "regions" } as const;

/** The vocabulary with one value added: a contest, or a grade, round or region of `contest`. */
export function addVocabulary(vocabulary: SourceFileVocabulary, fact: VocabularyFact, contest: string | undefined, value: string): SourceFileVocabulary {
  const text = value.trim();
  if (!text) return vocabulary;
  if (fact === "kind") return { ...vocabulary, types: sorted([...vocabulary.types ?? [], text]) };
  if (fact === "contest") return { ...vocabulary, contests: sorted([...vocabulary.contests, text.toUpperCase()]) };
  const list = lists[fact];
  const key = contestKey(contest);
  return { ...vocabulary, [list]: { ...vocabulary[list], [key]: sorted([...vocabulary[list][key] ?? [], text]) } };
}

/** A source file's facts, as the table's dropdowns need them. */
interface FileFacts { contest?: string; level?: string; round?: string; region?: string; year?: number; customType?: string }

/** What each fact's dropdown offers: the values the files have and those added by hand, grades, rounds and regions by contest. */
export interface FactChoices {
  contests: string[];
  /** Types named by hand, beside the fixed ones. */
  types: string[];
  years: string[];
  levels(contest: string | undefined): string[];
  rounds(contest: string | undefined): string[];
  regions(contest: string | undefined): string[];
}

export function factChoices(files: FileFacts[], vocabulary: SourceFileVocabulary): FactChoices {
  const byContest = (pick: (file: FileFacts) => string | undefined, added: Record<string, string[]>) => {
    const seen = new Map<string, string[]>();
    for (const file of files) {
      const value = pick(file);
      if (value) seen.set(contestKey(file.contest), [...seen.get(contestKey(file.contest)) ?? [], value]);
    }
    return (contest: string | undefined) => ({ seen: seen.get(contestKey(contest)) ?? [], added: added[contestKey(contest)] ?? [] });
  };
  const levels = byContest(file => file.level, vocabulary.levels);
  const rounds = byContest(file => file.round, vocabulary.rounds);
  const regions = byContest(file => file.region, vocabulary.regions);
  return {
    contests: sorted([...files.flatMap(file => file.contest ? [file.contest] : []), ...vocabulary.contests]),
    types: sorted([...files.flatMap(file => file.customType ? [file.customType] : []), ...vocabulary.types ?? []]),
    years: sorted(files.flatMap(file => file.year ? [String(file.year)] : [])).reverse(),
    levels: contest => { const { seen, added } = levels(contest); return [...new Set([...contestLevels(contest, seen), ...sorted(added)])]; },
    // The contest's standard rounds, then any other its files name; the main round has a choice of its own.
    rounds: contest => { const { seen, added } = rounds(contest);
      return sortRounds(contest, [...contestRounds(contest).flatMap(item => [...item.includes ?? [], item.key]), ...[...seen, ...added].map(round => includedRound(contest, round) ?? normalizeRound(contest, round))]).filter(Boolean); },
    regions: contest => { const { seen, added } = regions(contest); return sorted([...seen, ...added]); },
  };
}
