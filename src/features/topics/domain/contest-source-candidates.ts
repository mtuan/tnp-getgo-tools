import { levelFromLabel, safeDecode } from "../../source-pdf-sync/domain/source-pdf-sync.js";
import { coverageCellKey, type ContestCoverage, type CoverageLevel } from "./contest-coverage.js";

/**
 * Which source-site files could fill a contest's missing slots. Every file a source site stored or found is read
 * for its contest, year, level and kind, from the archive index first and then its label and file name
 * ("Grade-4_ITMC2019.pdf" is ITMC, 2019, grade 4). Answer keys, results, rules, handbooks and practice sets are
 * never papers; a compilation ("Tong hop de thi ... khoi 4") may hold the paper, so it is offered as a weaker match.
 */

/** A file a source site stored (it has a path under sources/) or only found on its last scan. */
export interface SourceCandidateFile {
  siteId: string;
  siteName: string;
  url: string;
  /** Relative to sources/; absent until downloaded. */
  path?: string;
  label?: string;
  year?: number;
  level?: string;
  contest?: string;
  /** The archive folder under sources/ the site stores into ("itmc", "monsu-vn"). */
  folder: string;
  sha256?: string;
}

export type SourceFileKind = "paper" | "compilation" | "answers" | "practice" | "other";

/** `region` is set only when the file names one ("Euro", a country) or its site carries one edition (matematica.pt: Euro). */
export interface SourceFileFacts { contest?: string; year?: number; level?: string; region?: string; kind: SourceFileKind }

/** "exact": the file names the slot's contest, level and year. "undated": the right level, no year (a compilation or an undated file). */
export type CandidateMatch = "exact" | "undated";

export interface SourceCandidate extends SourceCandidateFile { match: CandidateMatch; kind: SourceFileKind; facts: SourceFileFacts }

/**
 * Where a catalogued file stands against the folder: in-quizzes (its slot has a quiz), fills-missing (its slot is
 * missing), no-topic (its level has no topic in the folder), not-paper (answers, results, practice), unplaced
 * (no level or year could be read).
 */
export type CatalogStatus = "in-quizzes" | "fills-missing" | "no-topic" | "not-paper" | "unplaced";

export interface CatalogFile extends SourceCandidateFile { facts: SourceFileFacts; status: CatalogStatus }

export interface ContestSourceCandidates {
  /** Every file of the contest on the source sites, with what was read from it and how it maps to the folder. */
  catalog: CatalogFile[];
  /** Candidates per missing slot, keyed by coverageCellKey. */
  cells: Record<string, SourceCandidate[]>;
  /** How many of the contest's files were read, and how many of them are question papers. */
  scanned: { files: number; papers: number };
}

/** Lowercase, without accents, with separators as spaces: "Tổng_hợp-đề" → "tong hop de". */
export const plainText = (value: string) => safeDecode(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d")
  .toLowerCase().replace(/\.(pdf|docx?|zip)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();

const contestWords: Array<[RegExp, string]> = [
  [/\bitmc/, "ITMC"], [/\bseamo/, "SEAMO"], [/\biksc/, "IKSC"], [/\biklc/, "IKLC"], [/\bikmc|\bkangaroo|\bkangourou|\bkanguru|\bcanguro/, "IKMC"],
  [/\bamc ?(?:8|10|12)\b/, "AMC"], [/\bsasmo/, "SASMO"], [/\btimo\b/, "TIMO"], [/\bhkimo/, "HKIMO"],
];
/** Archive folders that hold one contest's papers. */
const contestFolders: Record<string, string> = { ikmc: "IKMC", iksc: "IKSC", iklc: "IKLC", itmc: "ITMC", seamo: "SEAMO" };

const answerWords = /\b(?:answers?|answer ?key|dap ?an|loi ?giai|solutions?|huong dan giai)\b/;
const otherWords = /\b(?:ket ?qua|xep ?hang|results?|ranking|danh ?sach|ds|the ?le|rules?|noi ?quy|so ?tay|handbook|thu ?moi|invitation|cam ?on|phieu|registration|dang ?ky|phu ?luc|certificate|giay ?chung ?nhan|hinh ?anh|hdt\d*|hoi ?dong)\b/;
const practiceWords = /\b(?:thi ?thu|mock|practice|luyen|on ?tap|chu ?de|bai ?tap|bai ?toan|sample|demo|trial|suy ?luan)\b/;
const compilationWords = /\b(?:tong ?hop|tuyen ?tap|collection|compilation)\b/;

/** The level a file name gives: "grade 4", "khoi 4", "lop4" → "grade-4"; "Seamo X Paper B" → "x-paper-b"; Kangaroo levels. */
export function levelFromText(text: string): string | undefined {
  const paper = /\bpaper ?([a-f])\b/.exec(text);
  if (paper) return `${/\bseamo ?x\b|\bx ?paper\b/.test(text) ? "x-" : ""}paper-${paper[1]}`;
  const grade = /\b(?:grade|khoi|lop|class|g)(?: ?lop)? ?(\d{1,2})\b/.exec(text) ?? /\b(?:itmc|seamo)(\d{1,2})\b/.exec(text);
  if (grade && Number(grade[1]) >= 1 && Number(grade[1]) <= 12) return `grade-${Number(grade[1])}`;
  return levelFromLabel(text) ?? undefined;
}

const regionWords: Array<[RegExp, string]> = [
  [/\beuro(?:pe|pean)?\b/, "Euro"], [/\bcanada\b/, "Canada"], [/\bsingapore\b/, "Singapore"], [/\b(?:intl|inter|international)\b/, "Inter"],
];
/** Sites that carry one region's edition of every paper. */
const siteRegions: Array<[RegExp, string]> = [[/matematica/, "Euro"]];

const yearPattern = /(?:^|[^0-9])((?:19[89]|20[0-4])\d)(?![0-9])/;

/** A file's contest, year, level and kind, from its index entry, then its label and file name. */
export function sourceFileFacts(file: SourceCandidateFile): SourceFileFacts {
  const name = (file.path ?? file.url).split(/[\\/]/).pop() ?? "";
  const raw = `${file.label ?? ""} ${name}`;
  const text = plainText(raw);
  const named = contestWords.find(([pattern]) => pattern.test(text))?.[1];
  const contest = file.contest?.toUpperCase() ?? named ?? contestFolders[file.folder];
  const year = file.year ?? Number(yearPattern.exec(safeDecode(raw))?.[1] ?? NaN);
  const level = file.level && !["answers", "other"].includes(file.level) ? file.level : levelFromText(text);
  const region = regionWords.find(([pattern]) => pattern.test(text))?.[1] ?? siteRegions.find(([pattern]) => pattern.test(file.siteId))?.[1];
  const kind: SourceFileKind = file.level === "answers" || answerWords.test(text) ? "answers"
    : file.level === "other" || otherWords.test(text) ? "other"
    : practiceWords.test(text) ? "practice"
    : compilationWords.test(text) ? "compilation" : "paper";
  return { ...(contest ? { contest } : {}), ...(Number.isFinite(year) ? { year } : {}), ...(level ? { level } : {}), ...(region ? { region } : {}), kind };
}

/** A level topic's level: "itmc-main-grade-4" → "grade-4", "seamo-main-x-paper-a" → "x-paper-a", "ikmc-main-pre-ecolier" → "pre-ecolier". */
export function levelSlug(topicId: string, contest: string): string {
  const main = /-main-(.+)$/.exec(topicId);
  if (main) return main[1];
  return topicId.replace(new RegExp(`^${contest.toLowerCase()}-`), "");
}

const papersFirst = (a: SourceCandidate, b: SourceCandidate) =>
  Number(a.match !== "exact") - Number(b.match !== "exact") || Number(!a.path) - Number(!b.path) || (a.path ?? a.url).localeCompare(b.path ?? b.url, undefined, { numeric: true });

/** One file per paper: a stored copy wins over a found link, and files with the same bytes or link are one. */
function distinct(files: SourceCandidateFile[]): SourceCandidateFile[] {
  const seen = new Set<string>();
  const result: SourceCandidateFile[] = [];
  for (const file of [...files].sort((a, b) => Number(!a.path) - Number(!b.path))) {
    const keys = [file.sha256 && `sha:${file.sha256}`, file.url && `url:${file.url}`].filter((key): key is string => Boolean(key));
    if (keys.some(key => seen.has(key))) continue;
    keys.forEach(key => seen.add(key));
    result.push(file);
  }
  return result;
}

/** The contest's question papers (not compilations) by the folder's level topic and year: slots known to have been held. */
export function sourcePaperSlots(contest: string, levels: CoverageLevel[], files: SourceCandidateFile[]): Array<{ level: string; year: number; region?: string }> {
  const topics = new Map(levels.map(level => [levelSlug(level.topicId, contest), level.topicId]));
  const slots = new Map<string, { level: string; year: number; region?: string }>();
  for (const file of files) {
    const facts = sourceFileFacts(file);
    const level = facts.level && topics.get(facts.level);
    if (facts.contest !== contest.toUpperCase() || facts.kind !== "paper" || !level || !facts.year) continue;
    slots.set(`${level}|${facts.year}|${facts.region ?? ""}`, { level, year: facts.year, ...(facts.region ? { region: facts.region } : {}) });
  }
  return [...slots.values()];
}

/**
 * The source files that could fill each missing slot of a contest folder (its name is the contest: "ITMC"),
 * and the catalog of every file of the contest. Regions are not told apart: a file is offered
 * for the slot's level and year in every region.
 */
export function matchSourceCandidates(contest: string, coverage: Pick<ContestCoverage, "levels" | "cells">, files: SourceCandidateFile[]): ContestSourceCandidates {
  const wanted = contest.toUpperCase();
  const read = distinct(files).map(file => ({ file, facts: sourceFileFacts(file) })).filter(({ facts }) => facts.contest === wanted);
  const usable = read.filter(({ facts }) => facts.kind === "paper" || facts.kind === "compilation");
  const slugs = new Map(coverage.levels.map(level => [levelSlug(level.topicId, contest), level.topicId]));
  const cells: Record<string, SourceCandidate[]> = {};
  for (const cell of coverage.cells) {
    if (cell.status !== "missing") continue;
    const slug = levelSlug(cell.level, contest);
    const found: SourceCandidate[] = [];
    for (const { file, facts } of usable) {
      if (facts.level !== slug || (facts.region && cell.region && facts.region !== cell.region)) continue;
      const match: CandidateMatch | null = facts.year === cell.year && facts.kind === "paper" ? "exact" : facts.year === undefined || facts.kind === "compilation" ? "undated" : null;
      if (match) found.push({ ...file, match, kind: facts.kind, facts });
    }
    if (found.length) cells[coverageCellKey(cell.level, cell.year, cell.region)] = found.sort(papersFirst);
  }
  const catalog = read.map(({ file, facts }): CatalogFile => ({ ...file, facts, status: catalogStatus(facts, slug => slugs.get(slug), coverage) }))
    .sort((a, b) => (a.facts.year ?? 0) - (b.facts.year ?? 0) || (a.facts.level ?? "").localeCompare(b.facts.level ?? "", undefined, { numeric: true }));
  return { catalog, cells, scanned: { files: read.length, papers: read.filter(({ facts }) => facts.kind === "paper").length } };
}

function catalogStatus(facts: SourceFileFacts, topicOf: (slug: string) => string | undefined, coverage: Pick<ContestCoverage, "cells">): CatalogStatus {
  if (facts.kind !== "paper" && facts.kind !== "compilation") return "not-paper";
  if (!facts.level) return "unplaced";
  const topic = topicOf(facts.level);
  if (!topic) return "no-topic";
  if (!facts.year) return "unplaced";
  const cells = coverage.cells.filter(cell => cell.level === topic && cell.year === facts.year && (!facts.region || !cell.region || cell.region === facts.region));
  if (cells.some(cell => cell.quizzes.length)) return "in-quizzes";
  return cells.some(cell => cell.status === "missing") ? "fills-missing" : "unplaced";
}
