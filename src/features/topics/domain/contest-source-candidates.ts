import { contestFromText, levelFromText as sourceSiteLevel } from "../../source-sites/domain/source-file-facts.js";
import { levelFromLabel, safeDecode } from "../../source-pdf-sync/domain/source-pdf-sync.js";
import { contestRounds, includedRound, normalizeRound, readRound } from "./contest-rounds.js";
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
  /** The round it was put in the contest's archive for, when not the main one. */
  round?: string;
  contest?: string;
  /** The archive folder under sources/ the site stores into ("itmc", "monsu-vn"). */
  folder: string;
  sha256?: string;
  /** Read from the PDF: its first page's title ("Tổng hợp đề thi kỳ thi IKMC khối 1-2 các năm"). */
  documentTitle?: string;
  /** One exam of a PDF that holds several: its first and last page, and its heading ("ĐỀ SỐ 2: Math Kangaroo 2011 in USA"). */
  pages?: [number, number];
  heading?: string;
  /** The same document stored elsewhere (identical bytes or link), counted once with this file. */
  twins?: SourceCandidateFile[];
  /** The round an earlier exam's heading named, for an exam whose own heading names none (see `examFiles`). */
  sectionRound?: string;
  /** Only the PDF's first pages were read: its exams are not known yet. */
  partlyRead?: boolean;
  /** What someone set by hand for this file (or this exam of it); it wins over everything read. */
  manual?: ManualFileFacts;
  /** Kept in an archive folder no source site lists (a backup, such as getgo-v3-backup): it has no source site page. */
  noSitePage?: true;
}

/** Where a file can be shown on a source site page: itself, else an identical copy on a site that has one. */
export function onSitePage<T extends SourceCandidateFile>(file: T, twins: SourceCandidateFile[] = []): SourceCandidateFile | undefined {
  return [file, ...twins, ...file.twins ?? []].find(copy => !copy.noSitePage);
}

/** Facts set by hand for a source file. `round: "main"` is the main round. */
export interface ManualFileFacts {
  contest?: string; year?: number; level?: string; round?: string; region?: string; kind?: SourceFileKind;
  /** A type named by hand ("Đề minh họa"): shown as the file's type, catalogued as "other". */
  type?: string;
}

const sourceFileKinds: SourceFileKind[] = ["paper", "compilation", "answers", "practice", "other"];

/** The key a file's manual facts are kept under: its path (with the exam's pages for one exam of a PDF), or its link. */
export const manualFactsKey = (file: { path?: string; url: string; pages?: [number, number] }) =>
  file.path ? (file.pages ? `${file.path}#${file.pages[0]}-${file.pages[1]}` : file.path) : file.url;

/** A fact someone can set by hand. */
export type ManualFact = Exclude<keyof ManualFileFacts, "type">;

/**
 * The manual facts with one changed: a value sets it ("main" for the main round, a year as digits), "" clears it
 * (the file has none), null takes it back to what is read. null when none is left.
 */
export function withManualFact(manual: ManualFileFacts | undefined, fact: ManualFact, value: string | null): ManualFileFacts | null {
  const next: ManualFileFacts = { ...manual };
  const text = value?.trim() ?? null;
  if (text === null) { delete next[fact]; if (fact === "kind") delete next.type; }
  else if (!text) { if (fact === "year") next.year = 0; else if (fact !== "kind") next[fact] = ""; }
  else if (fact === "year") { if (!/^\d{4}$/.test(text)) throw new Error("A year has four digits."); next.year = Number(text); }
  else if (fact === "kind") {
    // One of the catalog's kinds, or a type named by hand, catalogued as other.
    if (sourceFileKinds.includes(text as SourceFileKind)) { next.kind = text as SourceFileKind; delete next.type; }
    else { next.kind = "other"; next.type = text; }
  }
  else next[fact] = text;
  return Object.keys(next).length ? next : null;
}

/** A file's manual facts: those set for the whole file, then those set for its exam. */
export function manualFactsFor(stored: Record<string, ManualFileFacts>, file: { path?: string; url: string; pages?: [number, number] }): ManualFileFacts | undefined {
  const { whole, exam } = manualFactsParts(stored, file);
  // One exam of a PDF takes only the PDF's type, contest and grade: its year, round and region are its own.
  const shared = whole && file.pages ? sharedManualFacts(whole) : whole;
  return shared || exam ? { ...shared, ...exam } : undefined;
}

/** The facts every exam of a PDF takes from the PDF's own: type, contest and grade. */
export function sharedManualFacts({ year: _year, round: _round, region: _region, ...shared }: ManualFileFacts): ManualFileFacts | undefined {
  return Object.keys(shared).length ? shared : undefined;
}

/** Where a file's manual facts come from: those of the whole file, and those of its exam with the key they are kept under. */
export interface ManualFactsParts { whole?: ManualFileFacts; exam?: ManualFileFacts; examKey?: string }

export function manualFactsParts(stored: Record<string, ManualFileFacts>, file: { path?: string; url: string; pages?: [number, number] }): ManualFactsParts {
  const whole = stored[file.path ?? file.url];
  // An exam is found by its first page too, so facts set by hand stay with it when its last page is read anew.
  const examKey = !file.pages ? undefined : stored[manualFactsKey(file)] ? manualFactsKey(file)
    : Object.keys(stored).find(key => key.startsWith(`${file.path}#${file.pages![0]}-`));
  return { ...(whole ? { whole } : {}), ...(examKey ? { exam: stored[examKey], examKey } : {}) };
}

export type SourceFileKind = "paper" | "compilation" | "answers" | "practice" | "other";

/** `region` is set only when the file names one ("Euro", a country) or its site carries one edition (matematica.pt: Euro). */
export interface SourceFileFacts { contest?: string; year?: number; level?: string; region?: string; round?: string; kind: SourceFileKind;
  /** The paper's own name for its round, when that round is shown inside another ("Pre-NE" in ITMC's national round). */
  paperRound?: string }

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
/** The contests the source files are read for: IKMC, SEAMO, ITMC, …; a content-v3 folder of that name is one. */
export const contestNames = [...new Set(contestWords.map(([, name]) => name))];
/**
 * The contests the source files name (by what is read from them or set by hand) and those added by hand, by their
 * name in capitals, with how many files name each.
 */
export function contestsNamed(files: SourceCandidateFile[], added: string[] = []): Map<string, number> {
  const named = new Map<string, number>(added.map(name => [name.trim().toUpperCase(), 0]));
  for (const file of distinct(files)) {
    const contest = sourceFileFacts(file).contest?.toUpperCase();
    if (contest) named.set(contest, (named.get(contest) ?? 0) + 1);
  }
  named.delete("");
  return named;
}

/** Archive folders that hold one contest's papers. */
const contestFolders: Record<string, string> = { ikmc: "IKMC", iksc: "IKSC", iklc: "IKLC", itmc: "ITMC", seamo: "SEAMO" };

// "…-KEY.pdf": an answer key named by its last word.
const answerWords = /\b(?:answers?|answer ?key|dap ?an|loi ?giai|solutions?|huong dan giai)\b|\bkey$/;
const otherWords = /\b(?:ket ?qua|xep ?hang|results?|ranking|danh ?sach|ds|the ?le|rules?|noi ?quy|so ?tay|handbook|thu ?moi|invitation|cam ?on|phieu|registration|dang ?ky|phu ?luc|certificate|giay ?chung ?nhan|hinh ?anh|hdt\d*|hoi ?dong)\b/;
const practiceWords = /\b(?:thi ?thu|mock|practice|luyen|on ?tap|chu ?de|bai ?tap|bai ?toan|sample|demo|trial|suy ?luan)\b/;
/** An answer sheet or how to fill one in: a form, though it says "answer". */
const formWords = /\b(?:answer ?sheets?|phieu ?tra ?loi|phieu ?tltn|tltn|instructions? for|huong ?dan ?dien)\b/;
const compilationWords = /\b(?:tong ?hop|tuyen ?tap|collection|compilation)\b/;

/** The level a file name gives: "grade 4", "khoi 4", "lop4" → "grade-4"; "Seamo X Paper B" → "x-paper-b"; Kangaroo levels. */
export function levelFromText(text: string, contest?: string): string | undefined {
  const paper = /\bpaper ?([a-f])\b/.exec(text);
  if (paper) return `${/\bseamo ?x\b|\bx ?paper\b/.test(text) ? "x-" : ""}paper-${paper[1]}`;
  const grade = /\b(?:grade|khoi|lop|class|g)(?: ?lop)? ?(\d{1,2})\b/.exec(text) ?? /\b(?:itmc|seamo)(\d{1,2})\b/.exec(text);
  if (grade && Number(grade[1]) >= 1 && Number(grade[1]) <= 12) return `grade-${Number(grade[1])}`;
  const kangaroo = levelFromLabel(text);
  if (kangaroo) return kangaroo;
  // Then as the source site pages read it, so a grade they show counts here too ("SEAMO_X_PAPER_A2020", "De_SEAMO_A_2023").
  const read = sourceSiteLevel(text, contest);
  return read?.startsWith("paper-") && /\bseamo ?x\b|\bx ?paper\b/.test(text) ? `x-${read}` : read;
}

const regionWords: Array<[RegExp, string]> = [
  [/\beuro(?:pe|pean)?\b/, "Euro"], [/\bcanada\b/, "Canada"], [/\bsingapore\b/, "Singapore"], [/\b(?:usa|united states)\b/, "USA"],
  [/\b(?:intl|inter)\b/, "Inter"],
];
/** Sites that carry one region's edition of every paper. */
const siteRegions: Array<[RegExp, string]> = [[/matematica/, "Euro"]];

const yearPattern = /(?:^|[^0-9])((?:19[89]|20[0-4])\d)(?![0-9])/;

const textYear = (value: string) => {
  const year = Number(yearPattern.exec(value)?.[1] ?? NaN);
  return Number.isFinite(year) ? year : undefined;
};

const kangarooGrades: Array<[number, string]> = [[2, "pre-ecolier"], [4, "ecolier"], [6, "benjamin"], [8, "cadet"], [10, "junior"], [12, "student"]];
/**
 * The levels a contest's papers can have, for picking one by hand: the Kangaroo levels for IKMC, IKSC and IKLC; for
 * another contest kindergarten, then the levels its files already have (`seen`), or school grades when they have none.
 */
/** The level of a kindergarten (mầm non) paper. */
export const kindergarten = "kindergarten";

export function contestLevels(contest: string | undefined, seen: string[]): string[] {
  const name = contest?.toUpperCase();
  if (name === "IKMC" || name === "IKSC" || name === "IKLC") return kangarooGrades.map(([, level]) => level);
  const known = [...new Set(seen.filter(level => level && level !== "answers" && level !== "other" && level !== kindergarten))]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return [kindergarten, ...known.length ? known : Array.from({ length: 12 }, (_, index) => `grade-${index + 1}`)];
}

/** A Kangaroo paper is named by grade on Vietnamese sites ("khối 1-2", "Levels 1 and 2"): the level for that grade. */
function kangarooLevel(level: string | undefined, text: string): string | undefined {
  const grade = /^grade-(\d+)$/.exec(level ?? "")?.[1] ?? /\blevels? (\d{1,2})\b/.exec(text)?.[1];
  return grade ? kangarooGrades.find(([last]) => Number(grade) <= last)?.[1] : level;
}

/** What a piece of text says is: an answer key, a non-paper, a practice set, a compilation or a paper. */
function kindOf(text: string, compilations = true): SourceFileKind {
  return formWords.test(text) ? "other" : answerWords.test(text) ? "answers" : otherWords.test(text) ? "other" : practiceWords.test(text) ? "practice"
    : compilations && compilationWords.test(text) ? "compilation" : "paper";
}

/**
 * A file's contest, year, level, region, round and kind. The index entry comes first, then its label and file
 * name, then what the PDF itself says (its title, and for one exam of a compilation, that exam's heading, which
 * also wins for the year, the region and the round).
 */
const anyYear = /(?<!\d)(?:19|20)\d\d(?!\d)/;

/**
 * A PDF's exams as files of their own, each with its pages and heading. A compilation names the round once per
 * section ("ĐỀ SỐ 1: Đề thi Vòng loại…", then "ĐỀ SỐ 2", "ĐỀ SỐ 3"), so an exam whose heading names no round is in the
 * round of the exam before it, unless its heading has a year ("2019 National Examinations" is a main-round paper).
 * The source site pages and the Contests catalog both read exams this way.
 */
export function examFiles<T extends SourceCandidateFile>(file: T, exams: Array<{ pages: [number, number]; heading: string }>): T[] {
  let section: string | undefined;
  const contest = exams.length ? sourceFileFacts(file).contest : undefined;
  return exams.map(exam => {
    section = readRound(contest, exam.heading) ?? section;
    return { ...file, pages: exam.pages, heading: exam.heading, ...(section ? { sectionRound: section } : {}) };
  });
}

const factsRead = new Map<string, SourceFileFacts>();
/** Well above the number of source files; it only stops the map from growing without end. */
const mostFactsKept = 50_000;

/**
 * A file's facts, read once per file: every contest asks for the facts of all source files, and reading them from
 * the names is slow. The key holds everything `readSourceFileFacts` uses, so an edited file is read again.
 */
export function sourceFileFacts(file: SourceCandidateFile): SourceFileFacts {
  const key = JSON.stringify([file.path ?? file.url, file.label, file.documentTitle, file.heading, file.folder, file.siteId, file.contest,
    file.year, file.level, file.round, Boolean(file.pages), file.sectionRound, file.manual]);
  let facts = factsRead.get(key);
  if (!facts) {
    if (factsRead.size >= mostFactsKept) factsRead.clear();
    factsRead.set(key, facts = readSourceFileFacts(file));
  }
  return { ...facts };
}

function readSourceFileFacts(file: SourceCandidateFile): SourceFileFacts {
  const name = (file.path ?? file.url).split(/[\\/]/).pop() ?? "";
  const named = plainText(`${file.label ?? ""} ${name}`);
  const title = plainText(file.documentTitle ?? "");
  const heading = plainText(file.heading ?? "");
  const all = `${heading} ${named} ${title}`;
  const contestIn = (text: string) => contestWords.find(([pattern]) => pattern.test(text))?.[1];
  // The contests Tools reads papers for first, then any other the source sites know (ASMO, HKIMO, BIG BAY BEI, …).
  const contest = file.contest?.toUpperCase() ?? contestIn(named) ?? contestIn(title) ?? contestIn(heading) ?? contestFolders[file.folder]
    ?? contestFromText(`${file.label ?? ""} ${name}`)?.toUpperCase() ?? contestFromText(file.documentTitle ?? "")?.toUpperCase();
  const exam = Boolean(file.pages);
  const year = (exam ? textYear(file.heading ?? "") : undefined) ?? file.year ?? textYear(safeDecode(`${file.label ?? ""} ${name}`)) ?? textYear(file.heading ?? "");
  const listed = file.level && !["answers", "other"].includes(file.level) ? file.level : undefined;
  let level = listed ?? levelFromText(named, contest) ?? levelFromText(title, contest) ?? levelFromText(heading, contest);
  if (!listed && (contest === "IKMC" || contest === "IKSC" || contest === "IKLC")) level = kangarooLevel(level, all);
  const region = regionWords.find(([pattern]) => pattern.test(exam ? heading : all))?.[1] ?? siteRegions.find(([pattern]) => pattern.test(file.siteId))?.[1];
  const round = file.round ?? readRound(file.manual?.contest || contest, exam ? heading : all) ?? (exam && !anyYear.test(file.heading ?? "") ? file.sectionRound : undefined);
  // An exam of a practice set or answer book is that too, unless its heading names the year it was set
  // ("ĐỀ SỐ 01: 2018 Pre-NE" in a review book is a real paper); otherwise its heading tells.
  // The name says what a file is; the PDF's own first lines are often a paper's instructions ("write your answer"),
  // so they only tell a compilation ("Tổng hợp đề thi …").
  const namedKind = kindOf(named);
  const fileKind: SourceFileKind = namedKind !== "paper" ? namedKind : compilationWords.test(title) ? "compilation" : "paper";
  const dated = exam && textYear(file.heading ?? "") !== undefined;
  // A name that says it is something else (a form, results, rules) wins over a site listing it with the answers.
  const kind: SourceFileKind = namedKind === "other" || file.level === "other" ? "other" : file.level === "answers" ? "answers"
    : exam ? (fileKind === "paper" || fileKind === "compilation" || (fileKind === "practice" && dated) ? kindOf(heading, false) : fileKind) : fileKind;
  const manual = file.manual ?? {};
  const facts: SourceFileFacts = {
    ...(contest ? { contest } : {}), ...(year ? { year } : {}), ...(level ? { level } : {}), ...(region ? { region } : {}),
    ...(round ? { round } : {}), kind,
  };
  // A fact set to "" (a year to 0) by hand is cleared: the file has none, whatever is read.
  if (manual.contest !== undefined) { if (manual.contest) facts.contest = manual.contest.toUpperCase(); else delete facts.contest; }
  if (manual.year !== undefined) { if (manual.year) facts.year = manual.year; else delete facts.year; }
  if (manual.level !== undefined) { if (manual.level) facts.level = manual.level; else delete facts.level; }
  if (manual.region !== undefined) { if (manual.region) facts.region = manual.region; else delete facts.region; }
  if (manual.round !== undefined) { if (manual.round && manual.round !== "main") facts.round = manual.round; else delete facts.round; }
  if (manual.kind) facts.kind = manual.kind;
  // One name per round: "Global Round" set by hand on a SEAMO file is its SEAMO X round (see contest-rounds).
  if (facts.round) {
    const paperRound = includedRound(facts.contest, facts.round);
    const standard = normalizeRound(facts.contest, facts.round);
    if (paperRound) facts.paperRound = paperRound;
    if (standard) facts.round = standard; else delete facts.round;
  }
  return facts;
}

const roundSlug = (round: string) => round.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/**
 * A level topic's level, without the contest's round its ID names: "itmc-main-grade-4" → "grade-4",
 * "timo-main-pre-ne-grade-1" → "grade-1", "ikmc-main-pre-ecolier" → "pre-ecolier". SEAMO X keeps its levels of their
 * own: "seamo-main-x-paper-a" → "x-paper-a".
 */
export function levelSlug(topicId: string, contest: string): string {
  const main = /-main-(.+)$/.exec(topicId);
  if (main) {
    const round = contestRounds(contest).map(item => roundSlug(item.key)).find(slug => slug && main[1].startsWith(`${slug}-`));
    return round ? main[1].slice(round.length + 1) : main[1];
  }
  return topicId.replace(new RegExp(`^${contest.toLowerCase()}-`), "");
}

/** The round SEAMO X papers belong to once they sit in a "SEAMO X" round folder. */
export const seamoXRound = "SEAMO X";

/**
 * A file's facts as the folder's levels see them: when the folder keeps SEAMO X in its own round folder (no
 * "x-paper-b" level), an X Paper B is level "paper-b" of round "SEAMO X".
 */
function asFolderFacts(facts: SourceFileFacts, hasLevel: (slug: string) => boolean): SourceFileFacts {
  const inner = /^x-(paper-[a-f])$/.exec(facts.level ?? "")?.[1];
  return inner && !hasLevel(facts.level ?? "") && hasLevel(inner) ? { ...facts, level: inner, round: seamoXRound } : facts;
}

const papersFirst = (a: SourceCandidate, b: SourceCandidate) =>
  Number(a.match !== "exact") - Number(b.match !== "exact") || Number(!a.path) - Number(!b.path)
  || (a.path ?? a.url).localeCompare(b.path ?? b.url, undefined, { numeric: true }) || (a.pages?.[0] ?? 0) - (b.pages?.[0] ?? 0);

/**
 * The pages an archive file was cut out at ("… (site/all.pdf, pages 33–37)", the label contest-source-import gives
 * it): files cut at different pages share the PDF's link, but are different papers.
 */
const cutPages = (file: SourceCandidateFile) => /, pages (\d+–\d+)\)$/.exec(file.label ?? "")?.[1];

/** Whether a file is this exam of a PDF, cut out into a file of its own: the same source file and pages. */
export const isCutOf = (file: SourceCandidateFile, exam: SourceCandidateFile) =>
  Boolean(exam.path && exam.pages && file.label?.endsWith(`(${exam.path}, pages ${exam.pages[0]}–${exam.pages[1]})`));

/** One file per paper: a stored copy wins over a found link, and files with the same bytes or link are one. */
/**
 * One file per document: the same bytes (or link) stored on several sites count once. The other stored copies are
 * kept on it as `twins`, so where else it is stays in view.
 */
function distinct(files: SourceCandidateFile[]): SourceCandidateFile[] {
  const seen = new Map<string, SourceCandidateFile>();
  const result: SourceCandidateFile[] = [];
  // A downloaded copy first, then one with facts set by hand (they would be lost with it), then one a source site
  // lists before a backup's: the kept one can open its site page.
  for (const file of [...files].sort((a, b) => Number(!a.path) - Number(!b.path) || Number(!a.manual) - Number(!b.manual) || Number(Boolean(a.noSitePage)) - Number(Boolean(b.noSitePage)))) {
    const part = file.pages ? `#${file.pages.join("-")}` : "";
    const cut = cutPages(file);
    const keys = [file.sha256 && `sha:${file.sha256}${part}`, file.url && `url:${file.url}${part}${cut ? `#cut:${cut}` : ""}`].filter((key): key is string => Boolean(key));
    const kept = keys.map(key => seen.get(key)).find(Boolean);
    if (kept) {
      if (file.path && file.path !== kept.path && !kept.twins?.some(twin => twin.path === file.path)) kept.twins = [...kept.twins ?? [], file];
      continue;
    }
    const copy = { ...file };
    keys.forEach(key => seen.set(key, copy));
    result.push(copy);
  }
  return result;
}

/** The contest's question papers (not compilations) by the folder's level topic and year: slots known to have been held. */
export function sourcePaperSlots(contest: string, levels: CoverageLevel[], files: SourceCandidateFile[]): Array<{ level: string; year: number; region?: string; round?: string }> {
  const topics = new Map(levels.map(level => [levelSlug(level.topicId, contest), level.topicId]));
  const slots = new Map<string, { level: string; year: number; region?: string; round?: string }>();
  for (const file of files) {
    const facts = asFolderFacts(sourceFileFacts(file), slug => topics.has(slug));
    const level = facts.level && topics.get(facts.level);
    if (facts.contest !== contest.toUpperCase() || facts.kind !== "paper" || !level || !facts.year) continue;
    slots.set(`${level}|${facts.year}|${facts.region ?? ""}|${facts.round ?? ""}`,
      { level, year: facts.year, ...(facts.region ? { region: facts.region } : {}), ...(facts.round ? { round: facts.round } : {}) });
  }
  return [...slots.values()];
}

/**
 * The source files that could fill each missing slot of a contest folder (its name is the contest: "ITMC"),
 * and the catalog of every file of the contest. A file that names no region is offered in every region; one that
 * names a round only for that round.
 */
export function matchSourceCandidates(contest: string, coverage: Pick<ContestCoverage, "levels" | "cells">, files: SourceCandidateFile[]): ContestSourceCandidates {
  const wanted = contest.toUpperCase();
  const slugs = new Map(coverage.levels.map(level => [levelSlug(level.topicId, contest), level.topicId]));
  const read = distinct(files).map(file => ({ file, facts: asFolderFacts(sourceFileFacts(file), slug => slugs.has(slug)) })).filter(({ facts }) => facts.contest === wanted);
  const usable = read.filter(({ facts }) => facts.kind === "paper" || facts.kind === "compilation");
  const cells: Record<string, SourceCandidate[]> = {};
  for (const cell of coverage.cells) {
    if (cell.status !== "missing") continue;
    const slug = levelSlug(cell.level, contest);
    const found: SourceCandidate[] = [];
    for (const { file, facts } of usable) {
      if (facts.level !== slug || (facts.region && cell.region && facts.region !== cell.region)) continue;
      const sameRound = (facts.round ?? "") === cell.round;
      const match: CandidateMatch | null = facts.year === cell.year && facts.kind === "paper" && sameRound ? "exact"
        : (facts.year === undefined || facts.kind === "compilation") && (sameRound || !facts.round) ? "undated" : null;
      if (match) found.push({ ...file, match, kind: facts.kind, facts });
    }
    if (found.length) cells[coverageCellKey(cell.level, cell.year, cell.region, cell.round)] = found.sort(papersFirst);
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
  const cells = coverage.cells.filter(cell => cell.level === topic && cell.year === facts.year && cell.round === (facts.round ?? "")
    && (!facts.region || !cell.region || cell.region === facts.region));
  if (cells.some(cell => cell.quizzes.length)) return "in-quizzes";
  return cells.some(cell => cell.status === "missing") ? "fills-missing" : "unplaced";
}
