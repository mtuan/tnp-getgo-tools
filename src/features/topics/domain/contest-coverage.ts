import { z } from "zod";
import { detectQuizIconParts, detectYear } from "./quiz-icon-detection.js";
import type { ContestSourceCandidates } from "./contest-source-candidates.js";

/**
 * Which papers a contest folder (such as content-v3/IKMC) has, by level (its topics), year and region, and which
 * it is missing or holds more than once. Each quiz fills one slot: its topic is the level, its year is the stored
 * one, else its title's or ID's (a title can name the folder its PDF was found in, "codemath-vn/2025/…"), and its
 * region comes from its icon and fields, then its title and ID.
 *
 * The expected slots come from the coverage settings in the folder's manifest (`configuration.coverage`), edited
 * on the Coverage tab; what they leave out is inferred: each level and region is expected from its first quiz's
 * year to the contest's latest year in that region.
 */

export interface CoverageLevel {
  topicId: string; title: string; order: number;
  /** The round folders this level has a topic in ("" for the main round), when the contest keeps rounds in folders. */
  rounds?: string[];
}

export interface CoverageQuiz {
  topicId: string;
  quizId: string;
  title: string;
  /** The stored `year` field; the title and ID are read only when it is absent. */
  storedYear?: string;
  /** The icon's region ("Euro"), or the stored `region` field. */
  storedRegion?: string;
  status?: string;
  sourceSha256?: string;
  /** It keeps the PDF it was converted from (its own source.pdf), to show beside its questions. */
  hasSourcePdf?: true;
  /** The quiz's page in Tools. */
  route?: string;
  /** How many of its questions are reviewed (Static and Dynamic), of how many: all reviewed is done. */
  review?: { reviewed: number; total: number };
  /** Its questions, not counting shared contexts. */
  questionCount?: number;
  /** The quiz's manifest.json (or legacy quiz.json), for reading its source PDF. */
  manifestPath?: string;
  /** The round its round folder holds ("" for the main round); read from its title when absent. */
  storedRound?: string;
}

const year = z.number().int().min(1950).max(2100);
const yearRange = z.object({ from: year.optional(), to: year.optional() });

/** The coverage settings, kept in the contest folder's manifest as `configuration.coverage`. Every field is optional. */
export const contestCoverageConfigSchema = yearRange.extend({
  /** The region columns, in order, e.g. ["Inter", "Euro"]. */
  regions: z.array(z.string().trim().min(1)).optional(),
  /** The region of a quiz that names none; "Inter" by default once any quiz names a region. */
  defaultRegion: z.string().optional(),
  regionYears: z.record(z.string(), yearRange).optional(),
  levels: z.record(z.string(), yearRange.extend({ regions: z.record(z.string(), z.union([yearRange, z.literal(false)])).optional() })).optional(),
  /** The round sub-columns, in order ("" is the main round), e.g. ["", "Pre-NE"]. */
  rounds: z.array(z.string().trim()).optional(),
  /** Slots that were never held. A missing level, region or round means every one of that year. */
  notHeld: z.array(z.object({ year, level: z.string().optional(), region: z.string().optional(), round: z.string().optional() })).optional(),
});

export type CoverageYearRange = z.infer<typeof yearRange>;
export type ContestCoverageConfig = z.infer<typeof contestCoverageConfigSchema>;

/**
 * A quiz or source file marked as a copy of a better one (`keep`), by their contest-table keys ("quiz:<topic>/<quiz>",
 * "file:<path>#<from>-<to>"): it stops counting as a paper. Nothing is deleted; removing the mark undoes it.
 */
export interface DuplicateMark { item: string; keep: string }

/** The marks with `item` marked as a copy of `keep`, or (keep null) no longer marked. */
export function withDuplicate(marks: DuplicateMark[], item: string, keep: string | null): DuplicateMark[] {
  const rest = marks.filter(entry => entry.item !== item);
  return keep ? [...rest, { item, keep }] : rest;
}

/** Two quizzes or copies of a cell checked and found to be different papers: both kept, counted apart. */
export type DistinctPair = [string, string];

/** A contest's marks: copies set aside for a better one, and pairs checked to be different papers. */
export interface ContestMarks { duplicates: DuplicateMark[]; distinct: DistinctPair[] }

export const pairKey = (a: string, b: string) => [a, b].sort().join("\u0000");

/** The pairs with `a` and `b` marked as different papers, or (distinct false) no longer marked. */
export function withDistinct(pairs: DistinctPair[], a: string, b: string, distinct: boolean): DistinctPair[] {
  const rest = pairs.filter(pair => pairKey(...pair) !== pairKey(a, b));
  return distinct ? [...rest, [a, b].sort() as DistinctPair] : rest;
}

/** The settings with one slot marked not held, or no longer marked (a whole-year or whole-level entry is left alone). */
export function setSlotNotHeld(config: ContestCoverageConfig, slot: { level: string; year: number; region: string; round?: string }, notHeld: boolean): ContestCoverageConfig {
  const same = (item: NonNullable<ContestCoverageConfig["notHeld"]>[number]) =>
    item.year === slot.year && item.level === slot.level && (item.region ?? "") === slot.region && item.round === slot.round;
  const rest = (config.notHeld ?? []).filter(item => !same(item));
  const next = notHeld ? [...rest, { year: slot.year, level: slot.level, ...(slot.region ? { region: slot.region } : {}), ...(slot.round !== undefined ? { round: slot.round } : {}) }] : rest;
  return { ...config, notHeld: next.sort((a, b) => a.year - b.year || (a.level ?? "").localeCompare(b.level ?? "")) };
}

/**
 * have: one quiz, or several different papers (ITMC's "Exam 1" to "Exam 5"). duplicate: two quizzes of the slot
 * share a source PDF or a title once its year and region are left out. missing: expected and empty. not-held: listed in notHeld.
 * not-expected: outside the level's expected years or regions (a quiz there still shows).
 */
export type CoverageCellStatus = "have" | "duplicate" | "missing" | "not-held" | "not-expected";

export interface PlacedQuiz extends CoverageQuiz { year: number; region: string; round: string }

export interface CoverageCell {
  level: string;
  year: number;
  region: string;
  /** "" for the main round. */
  round: string;
  status: CoverageCellStatus;
  /** The papers that fill the slot. */
  quizzes: PlacedQuiz[];
  /** Mock, practice and deprecated quizzes of the slot: listed, never counted. */
  extras: PlacedQuiz[];
}

export interface ContestCoverage {
  levels: CoverageLevel[];
  /** Oldest first. */
  years: number[];
  /** [""] when no quiz names a region and the settings list none. */
  regions: string[];
  /** The main round "" first, then the other rounds quizzes or source papers name ("Pre-NE"). */
  rounds: string[];
  cells: CoverageCell[];
  /** Quizzes with no year in their title, ID or fields. */
  unplaced: CoverageQuiz[];
  totals: { have: number; missing: number; duplicate: number; expected: number };
  /** The saved settings; empty when none were saved. */
  config: ContestCoverageConfig;
  /** Source-site files that could fill the missing slots; absent when the sources could not be read. */
  sources?: ContestSourceCandidates;
  /** Quizzes and source files marked as copies of a better one (kept with the sources, see contest-duplicates). */
  duplicates?: DuplicateMark[];
  /** Pairs checked and found to be different papers (kept with the sources, see contest-duplicates). */
  distinct?: DistinctPair[];
  /** The rounds' display names: those round folders give in their manifest, else the contest's standard ones (see contest-rounds). */
  roundTitles?: Record<string, { en?: string; vi?: string }>;
}

/** Mock tests, practice sets and samples are not the contest's papers. */
const extraPattern = /\b(?:mock|practice|sample|demo|trial|luyen tap|thu)\b/i;
const isExtra = (quiz: CoverageQuiz) => quiz.status === "deprecated" || extraPattern.test(`${quiz.title} ${quiz.quizId.replace(/-/g, " ")}`);

/**
 * The round a title or file names, other than the main round: "Pre NE", "Preliminary National Examinations" →
 * "Pre-NE"; "National Final" → "Final"; "Vòng 2" → "Round 2". Undefined for the main round.
 */
export function detectRound(value: string): string | undefined {
  const text = value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, " ");
  if (/\bpre ?ne\b|\bpreliminary\b|\bvong so loai\b|\bvong loai quoc gia\b|\bso khao\b/.test(text)) return "Pre-NE";
  // In Vietnam the national qualifier ("Vòng loại quốc gia") is the preliminary round, the national final the Heat
  // round ("HEAT ROUND / VÒNG CHUNG KẾT QUỐC GIA" on TIMO papers), and the Final the international one.
  if (/\b(?:heat|vong loai|chung ket quoc gia)\b/.test(text)) return "Heat";
  if (/\b(?:final|chung ket)\b/.test(text)) return "Final";
  const round = /\b(?:round|vong) ?([2-9])\b/.exec(text);
  return round ? `Round ${round[1]}` : undefined;
}

/** The year, region and round a quiz is for; the region is empty when nothing names one, the round for the main round. */
export function quizSlot(quiz: CoverageQuiz): { year?: number; region?: string; round: string } {
  const detected = detectQuizIconParts(quiz.title, quiz.quizId);
  const year = Number((quiz.storedYear ? detectYear(quiz.storedYear) : undefined) ?? detected.year) || undefined;
  return { year, region: quiz.storedRegion || detected.region, round: quiz.storedRound ?? detectRound(`${quiz.title} ${quiz.quizId.replace(/-/g, " ")}`) ?? "" };
}

/**
 * A quiz's title without its year, region and working-copy words: "PreEcolier 2016 Inter", "PreEcolier 2016" and
 * "PreEcolier 2016 (Scan review draft)" are the same paper; "Ecolier 2013 Canada" is another country's paper.
 */
const paperName = (quiz: CoverageQuiz) => quiz.title.toLowerCase()
  .replace(/(?<!\d)(?:19|20)\d\d(?!\d)/g, " ").replace(/\b(?:euro|europe|european|inter|international|intl|scan|review|draft|copy)\b/g, " ")
  .replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Whether two of the papers are the same one: the same source PDF, or the same name. */
export function hasDuplicatePapers(papers: CoverageQuiz[]): boolean {
  const names = new Set<string>();
  const sources = new Set<string>();
  for (const quiz of papers) {
    const name = paperName(quiz);
    if (names.has(name) || (quiz.sourceSha256 && sources.has(quiz.sourceSha256))) return true;
    names.add(name);
    if (quiz.sourceSha256) sources.add(quiz.sourceSha256);
  }
  return false;
}

export const coverageCellKey = (level: string, year: number, region: string, round = "") =>
  round ? `${level}|${year}|${region}|${round}` : `${level}|${year}|${region}`;

function expectedRange(config: ContestCoverageConfig, level: string, region: string, firstYear: number | undefined, contestFirst: number, contestLast: number): CoverageYearRange | null {
  const levelConfig = config.levels?.[level];
  const regionConfig = levelConfig?.regions?.[region];
  if (regionConfig === false) return null;
  if (config.regions && !config.regions.includes(region)) return null;
  const from = regionConfig?.from ?? levelConfig?.from ?? config.regionYears?.[region]?.from ?? config.from ?? firstYear ?? contestFirst;
  const to = regionConfig?.to ?? levelConfig?.to ?? config.regionYears?.[region]?.to ?? config.to ?? contestLast;
  return { from, to };
}

/**
 * `sourceSlots`: levels and years a source site holds a question paper for (see contest-source-candidates). Such a
 * slot was held, so it is expected in the default region even outside the level's inferred years.
 * `mainRound`: false for a contest whose rounds all have names (see hasMainRound): papers are then never expected in
 * the unnamed round "", which is listed only when a quiz sits in it.
 */
export function buildContestCoverage(levels: CoverageLevel[], quizzes: CoverageQuiz[], config: ContestCoverageConfig | null,
  sourceSlots: Array<{ level: string; year: number; region?: string; round?: string }> = [], mainRound = true): ContestCoverage {
  const settings = config ?? {};
  const levelIds = new Set(levels.map(level => level.topicId));
  const slotted = quizzes.filter(quiz => levelIds.has(quiz.topicId)).map(quiz => ({ quiz, ...quizSlot(quiz) }));
  const named = slotted.some(item => item.region);
  const defaultRegion = settings.defaultRegion ?? (named || settings.regions?.length ? "Inter" : "");
  const placed: PlacedQuiz[] = [];
  const unplaced: CoverageQuiz[] = [];
  for (const item of slotted) {
    if (item.year) placed.push({ ...item.quiz, year: item.year, region: item.region ?? defaultRegion, round: item.round });
    else unplaced.push(item.quiz);
  }
  const foundRegions = [...new Set(placed.map(quiz => quiz.region))];
  // The regions set in the settings, then any other a quiz names (a KSF edition): its quiz still shows, though that
  // region is not expected (see expectedRange).
  const regions = settings.regions ? [...settings.regions, ...foundRegions.filter(region => !settings.regions!.includes(region)).sort()] : (foundRegions.length ? [defaultRegion, ...foundRegions.filter(region => region !== defaultRegion).sort()].filter((region, index, all) => all.indexOf(region) === index) : [defaultRegion]);
  const counted = placed.filter(quiz => !isExtra(quiz));
  // The main round first, then the rounds quizzes or source papers name; a round is expected only in the years it was held.
  const listed = settings.rounds ?? ["", ...[...new Set([...placed.map(quiz => quiz.round), ...sourceSlots.map(slot => slot.round ?? "")])].filter(Boolean).sort()];
  const rounds = mainRound || placed.some(quiz => !quiz.round) ? listed : listed.filter(Boolean);
  const roundYears = new Set([...placed.map(quiz => `${quiz.round}|${quiz.year}`), ...sourceSlots.map(slot => `${slot.round ?? ""}|${slot.year}`)]);
  // A source paper without a region is the default region's edition; one of a region the folder does not hold
  // (a USA edition of an Inter/Euro contest) marks nothing.
  const regionsNamed = regions.some(Boolean);
  const fromSources = new Set(sourceSlots.filter(slot => !slot.region || !regionsNamed || regions.includes(slot.region))
    .map(slot => coverageCellKey(slot.level, slot.year, slot.region && regions.includes(slot.region) ? slot.region : defaultRegion, slot.round)));

  // Per region: the contest's first and last year; per level and region: the level's first year.
  const regionSpan = new Map<string, { first: number; last: number }>();
  const levelFirst = new Map<string, number>();
  for (const quiz of counted) {
    const span = regionSpan.get(quiz.region);
    regionSpan.set(quiz.region, { first: Math.min(span?.first ?? quiz.year, quiz.year), last: Math.max(span?.last ?? quiz.year, quiz.year) });
    const key = `${quiz.topicId}|${quiz.region}`;
    levelFirst.set(key, Math.min(levelFirst.get(key) ?? quiz.year, quiz.year));
  }
  const allYears = [...placed.map(quiz => quiz.year), ...sourceSlots.map(slot => slot.year)];
  const anyFirst = Math.min(...allYears, settings.from ?? Infinity);
  const anyLast = Math.max(...allYears, settings.to ?? -Infinity);
  const ranges = new Map<string, CoverageYearRange | null>();
  for (const level of levels) for (const region of regions) {
    const span = regionSpan.get(region);
    ranges.set(`${level.topicId}|${region}`, expectedRange(settings, level.topicId, region, levelFirst.get(`${level.topicId}|${region}`),
      span?.first ?? anyFirst, span?.last ?? anyLast));
  }
  let first = anyFirst, last = anyLast;
  for (const range of ranges.values()) if (range) { first = Math.min(first, range.from ?? first); last = Math.max(last, range.to ?? last); }
  const years = Number.isFinite(first) && Number.isFinite(last) ? Array.from({ length: last - first + 1 }, (_, index) => first + index) : [];

  const bySlot = new Map<string, PlacedQuiz[]>();
  for (const quiz of placed) {
    const key = coverageCellKey(quiz.topicId, quiz.year, quiz.region, quiz.round);
    bySlot.set(key, [...bySlot.get(key) ?? [], quiz]);
  }
  const notHeld = (level: string, year: number, region: string, round: string) => (settings.notHeld ?? []).some(item =>
    item.year === year && (!item.level || item.level === level) && (!item.region || item.region === region) && (item.round === undefined || item.round === round));
  const folderRounds = new Set(levels.flatMap(level => level.rounds ?? []).filter(Boolean));
  const cells: CoverageCell[] = [];
  const totals = { have: 0, missing: 0, duplicate: 0, expected: 0 };
  for (const level of levels) for (const year of years) for (const region of regions) for (const round of rounds) {
    const all = bySlot.get(coverageCellKey(level.topicId, year, region, round)) ?? [];
    const papers = all.filter(quiz => !isExtra(quiz));
    const extras = all.filter(isExtra);
    const range = ranges.get(`${level.topicId}|${region}`);
    // A round kept in its own folder (SEAMO X) is expected only for the levels that have a topic there.
    const levelHasRound = !round || !folderRounds.has(round) || Boolean(level.rounds?.includes(round));
    const inRange = Boolean(range && year >= (range.from ?? year) && year <= (range.to ?? year)) && (!round || roundYears.has(`${round}|${year}`)) && levelHasRound;
    const skipped = notHeld(level.topicId, year, region, round);
    const expected = (inRange || fromSources.has(coverageCellKey(level.topicId, year, region, round))) && !skipped && (Boolean(round) || mainRound);
    const status: CoverageCellStatus = hasDuplicatePapers(papers) ? "duplicate" : papers.length ? "have"
      : skipped ? "not-held" : expected ? "missing" : "not-expected";
    if (expected) totals.expected += 1;
    if (status === "have") totals.have += 1;
    if (status === "duplicate") totals.duplicate += 1;
    if (status === "missing") totals.missing += 1;
    cells.push({ level: level.topicId, year, region, round, status, quizzes: papers, extras });
  }
  return { levels, years, regions, rounds, cells, unplaced, totals, config: settings };
}
