import { detectRound } from "./contest-coverage.js";

/**
 * Each well-known contest's own rounds, in the order they are held, with their names. A round has one key everywhere
 * ("" is the main round); the other names sites, files and people give it are read as that key. A contest not listed
 * here, and a round a contest does not list, keep the name they have.
 */
export interface StandardRound {
  /** The round as quizzes, source files and routes keep it: "", "Pre-NE", "Heat", "Final", "SEAMO X", "Round 2". */
  key: string;
  /** Absent for the only round of a contest: it shows as the main round. */
  name?: { en: string; vi: string };
  /** Other names of the round, in any case and with or without accents. */
  aliases?: string[];
  /** Rounds shown inside this one, whose papers keep saying which they are. */
  includes?: string[];
  /** How a file or quiz of this contest names the round, tried in the listed order before the general reading. */
  pattern?: RegExp;
}

const singleRound: StandardRound[] = [{ key: "", aliases: ["Main Round", "Round 1", "Vòng 1"] }];

/**
 * The contests run in Vietnam by Fermat Education: qualifying, then national (the papers say "HEAT ROUND / VÒNG CHUNG
 * KẾT QUỐC GIA"), then international ("FINAL ROUND"). File names shorten them to VL, VQG or CKQG, and QT.
 */
const qualifyingNationalInternational: StandardRound[] = [
  { key: "Pre-NE", name: { en: "Qualifying Round", vi: "Vòng loại" }, aliases: ["Preliminary", "Preliminary Round", "Qualifying", "Qualifier Round", "Vòng loại quốc gia", "Vòng sơ loại"],
    pattern: /\bpre ?ne\b|\bpreliminary\b|\bqualif(?:ying|ier)\b|\bvong (?:so )?loai\b|\bso khao\b|\bvl\b/ },
  { key: "Heat", name: { en: "National Round", vi: "Vòng quốc gia" }, aliases: ["Heat Round", "National", "National Final", "Vòng chung kết quốc gia"],
    pattern: /\bheat\b|\bnational (?:round|final)\b|\bvong quoc gia\b|\bchung ket quoc gia\b|\bvqg\b|\bckqg\b|\bvck qg\b/ },
  { key: "Final", name: { en: "International Round", vi: "Vòng quốc tế" }, aliases: ["Final Round", "International", "Global Round", "Vòng chung kết", "Vòng chung kết quốc tế"],
    pattern: /\bfinal\b|\bchung ket\b|\bvong quoc te\b|\bqt\b/ },
];

const standardRounds: Record<string, StandardRound[]> = {
  IKMC: singleRound,
  IKSC: singleRound,
  IKLC: singleRound,
  SASMO: singleRound,
  AMO: singleRound,
  SEAMO: [
    { key: "", name: { en: "National Round", vi: "Vòng quốc gia" }, aliases: ["Main Round", "National", "Round 1", "Vòng 1"] },
    { key: "SEAMO X", name: { en: "International Round", vi: "Vòng quốc tế" }, aliases: ["Global", "Global Round", "International", "X"] },
  ],
  ITMC: [
    // Most ITMC quizzes of the national round come from papers headed "Preliminary National Examinations (Pre-NE)", so
    // both are one round; the paper still says Pre-NE. To split them again, give Pre-NE an entry of its own.
    { key: "", name: { en: "National Round", vi: "Vòng quốc gia" }, aliases: ["Main Round", "National", "Round 1", "Vòng 1"], includes: ["Pre-NE"] },
    { key: "Final", name: { en: "International Round", vi: "Vòng quốc tế" }, aliases: ["International", "Global Round"] },
  ],
  IMAS: [
    { key: "", name: { en: "Round 1", vi: "Vòng 1" }, aliases: ["Main Round", "First Round"] },
    { key: "Round 2", name: { en: "Round 2", vi: "Vòng 2" }, aliases: ["Second Round"], pattern: /\b(?:round|vong) ?2(?!\d)|\bsecond round\b/ },
  ],
  // MathX heads its papers of TIMO's national round "Đề thi vòng 2"; only when nothing else in the name says the round.
  TIMO: qualifyingNationalInternational.map(item => item.key === "Heat" ? { ...item, aliases: [...item.aliases ?? [], "Round 2", "Vòng 2"] } : item),
  HKIMO: qualifyingNationalInternational,
  FMO: qualifyingNationalInternational,
  "BIG BAY BEI": qualifyingNationalInternational,
};

const plain = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const contestKey = (contest: string | undefined) => (contest ?? "").trim().toUpperCase();

/** The contest's standard rounds in order; none for a contest that has no list. */
export const contestRounds = (contest: string | undefined): StandardRound[] => standardRounds[contestKey(contest)] ?? [];

/**
 * Whether a paper that names no round is of the contest's main round. Not where every round has a name (TIMO's
 * qualifying, national and international): there, which round such a paper is for is not known.
 */
export const hasMainRound = (contest: string | undefined): boolean => {
  const rounds = contestRounds(contest);
  return !rounds.length || rounds.some(item => item.key === "");
};

/** The contest's key for a round under any of its names ("Global Round" of SEAMO → "SEAMO X"); another name is kept. */
export function normalizeRound(contest: string | undefined, round: string): string {
  const wanted = plain(round);
  if (!wanted || wanted === "main") return "";
  const found = contestRounds(contest).find(item => [item.key, item.name?.en ?? "", item.name?.vi ?? "", ...item.aliases ?? [], ...item.includes ?? []].some(name => name && plain(name) === wanted));
  return found ? found.key : round;
}

/** The name a paper keeps when its round is shown inside another ("Pre-NE" in ITMC's national round). */
export const includedRound = (contest: string | undefined, round: string): string | undefined =>
  contestRounds(contest).flatMap(item => item.includes ?? []).find(name => plain(name) === plain(round));

/** The round a title, file name or heading of the contest names, before `normalizeRound`; undefined when it names none. */
export function readRound(contest: string | undefined, value: string): string | undefined {
  const text = plain(value);
  const named = contestRounds(contest).find(item => item.pattern?.test(text))?.key;
  if (named !== undefined) return named;
  const detected = detectRound(value);
  // "Vòng 2" is TIMO's national round, but stays "Round 2" for a contest that has no such name.
  return detected === "Round 2" ? normalizeRound(contest, detected) : detected;
}

/** A round's place among the contest's rounds: its standard rounds in order, the main round first if not listed, then others. */
export function roundRank(contest: string | undefined, round: string): number {
  const rounds = contestRounds(contest);
  const index = rounds.findIndex(item => item.key === round);
  return index >= 0 ? index : round === "" && !rounds.length ? -1 : rounds.length;
}

/** The rounds in the contest's order; those it does not list come last, by name. */
export const sortRounds = (contest: string | undefined, rounds: Iterable<string>): string[] =>
  [...new Set(rounds)].sort((a, b) => roundRank(contest, a) - roundRank(contest, b) || a.localeCompare(b));

/** The names of the contest's rounds by key, for display. */
export const standardRoundTitles = (contest: string | undefined): Record<string, { en: string; vi: string }> =>
  Object.fromEntries(contestRounds(contest).flatMap(item => item.name ? [[item.key, item.name]] : []));

/** A round's name in the locale: its standard name, else the round itself; undefined for a main round with no name of its own. */
export function standardRoundName(contest: string | undefined, round: string, locale: "en" | "vi"): string | undefined {
  return standardRoundTitles(contest)[round]?.[locale] ?? (round || undefined);
}

/** The round a content folder holds, by its name: "National Round" and "Round 1" are the main round "". */
export function roundOfFolder(name: string): string {
  if (/\b(?:national|main|chinh)\b|\b(?:round|vong) ?1\b/i.test(name)) return "";
  return detectRound(name) ?? name;
}
