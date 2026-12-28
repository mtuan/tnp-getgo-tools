import { contestMetadata, levelMetadata } from "../../topics/domain/contest-metadata.js";
import { includedRound, readRound } from "../../topics/domain/contest-rounds.js";
import { plainText, sourceFileFacts } from "../../topics/domain/contest-source-candidates.js";
import { archiveLevelTitle, yearFromLabel, type ArchivePaper } from "./source-pdf-sync.js";

/**
 * What an imported paper is called: "<Grade> <Year> <Round> <Country/Region>", e.g. "Grade 3–4 2004 Main Round Australia".
 * A level such as Benjamin takes the grade's place, and a part that is not known is left out. Contests whose quizzes
 * already follow a pattern of their own (IKMC, IKSC, IKLC, SEAMO) keep it.
 */

/** How the papers head their rounds, by contest-rounds key; another round keeps its key. */
const roundWords: Record<string, string> = { "Pre-NE": "Preliminary Round", Heat: "Heat Round", Final: "Final Round" };
/** The main round's name, for the contests whose quizzes say it. */
const mainRoundWords: Record<string, string> = { AMC: "Main Round", ITMC: "National Round", IMAS: "Round 1" };
/** The country of a contest whose quizzes name it. */
const countries: Record<string, string> = { AMC: "Australia" };
const kangarooContests = new Set(["IKMC", "IKSC", "IKLC"]);

/** Words for study material that the source files' own reading still counts as papers. */
const otherThanPaper = /\b(?:week|prepare|booklet|de mau|chua de|material|tai lieu|ly thuyet|dang \d+)\b/;

const joined = (...parts: Array<string | number | undefined>) => parts.filter(part => part !== undefined && part !== "").join(" ");

/** The grades a paper's title states ("… lớp 5", "Grade 4", "amc_lop_5-_6"); they win over the topic's grades. "" when none. */
export function titleGrade(title: string): string {
  const match = /(?<!\p{L})(?:khối|khoi|lớp|lop|grade|class)\s*-?\s*(\d{1,2})(?!\d)(?:\s*[-–]\s*(\d{1,2})(?!\d))?/iu.exec(title.normalize("NFC").replaceAll("_", " "));
  if (!match || Number(match[1]) < 1 || Number(match[1]) > 12) return "";
  // "khoi-3-4" is two grades; "khoi-2-1" is grade 2, file 1.
  return Number(match[2]) === Number(match[1]) + 1 && Number(match[2]) <= 12 ? `${match[1]}–${match[2]}` : match[1];
}

/** "grade-3" → "Grade 3", or "Grade 3–4" when the paper's own label says it is for both; "benjamin" → "Benjamin". */
function levelName(level: string, label = ""): string {
  if (!/^(?:grade-)?\d/.test(level)) return archiveLevelTitle(level);
  const grades = levelMetadata(level).grades.map(String);
  const stated = titleGrade(label).split("–");
  return `Grade ${(grades.length === 1 && stated.length === 2 && stated.includes(grades[0]) ? stated : grades).join("–")}`;
}

/** The name of a paper in a contest's own archive; undefined for a collection, or a contest or level not known. */
function contestPaperName(contest: string, paper: ArchivePaper): string | undefined {
  const { level, year } = paper;
  if (!level) return undefined;
  if (kangarooContests.has(contest)) return joined(contest === "IKMC" ? "" : contest, archiveLevelTitle(level), year, paper.site === "matematica-pt" ? "Euro" : "");
  if (contest === "SEAMO") {
    const [, x, letter] = /^(x-)?paper-([a-f])$/.exec(level) ?? [];
    return letter && joined(`PAPER ${letter.toUpperCase()}`, year, x || paper.round === "SEAMO X" ? "X" : "");
  }
  if (!contestMetadata(contest)) return undefined;
  const main = (paper.label && includedRound(contest, readRound(contest, paper.label) ?? "")) || mainRoundWords[contest];
  return joined(levelName(level, paper.label), year, paper.round ? roundWords[paper.round] ?? paper.round : main, countries[contest]);
}

/** A link text a person wrote as a title: not a file name, a Drive ID or a download button ("TẢI 10 ĐỀ (PDF)", "Tài liệu"). */
function writtenTitle(label: string | undefined): string | undefined {
  const text = label?.trim().normalize("NFC");
  return text && text.includes(" ") && !/^(?:tải|tai|download|click|xem|tại đây|bấm|nhấn)(?![\p{L}])|\(pdf\)|^pdf$|\.(?:pdf|docx?)\b|^google drive file|^tài liệu$|^[^\s]*[_-][^\s]*$/iu.test(text) ? text : undefined;
}

/** The name of a paper in a mixed collection (codemath-vn), when its file name says which contest and level it is for. */
function collectionPaperName(paper: ArchivePaper): string | undefined {
  const facts = sourceFileFacts({ siteId: paper.contest ?? "", siteName: "", folder: paper.contest ?? "", url: paper.file, path: paper.file,
    ...(paper.label ? { label: paper.label } : {}), ...(paper.year ? { year: paper.year } : {}), ...(paper.level ? { level: paper.level } : {}), ...(paper.round ? { round: paper.round } : {}) });
  const text = plainText(`${paper.label ?? ""} ${paper.file.split("/").pop()}`);
  // A handbook, practice set or compilation is not the contest's paper of that year.
  if (facts.kind !== "paper" || otherThanPaper.test(text) || !facts.contest || !facts.level) return undefined;
  // "IKMC khoi 12" is grades 1 and 2 as often as grade 12.
  if (kangarooContests.has(facts.contest) && /\b(?:khoi|lop) ?(?:12|34|56|78)\b/.test(text)) return undefined;
  const [, x, letter] = /^(x-)?paper-([a-f])$/.exec(facts.level) ?? [];
  const level = letter ? `Grade ${levelMetadata(`paper-${letter}`).grades.join("–")}` : levelName(facts.level, paper.label ?? paper.file);
  const round = facts.round === "SEAMO X" || x ? "X" : facts.paperRound ?? (facts.round && (roundWords[facts.round] ?? facts.round));
  // A year in the name is the paper's; the archive's may be the year the site posted it.
  return joined(level, yearFromLabel(paper.label ?? "") ?? facts.year, facts.contest, round, letter && `Paper ${letter.toUpperCase()}`, facts.region === "Inter" ? "" : facts.region);
}

/** `fromFile`: nothing useful could be read, so the name still comes from the file and needs a person to rename it. */
export function archiveQuizName(paper: ArchivePaper, takenTitles: string[], fileTitle: string): { title: string; fromFile?: true } {
  if (paper.title?.trim()) return { title: paper.title.trim() };
  const contest = (paper.contest || "ikmc").toUpperCase();
  const own = contestPaperName(contest, paper);
  const read = own ?? (Number.isInteger(paper.year) && !paper.generic ? fileTitle : writtenTitle(paper.label) ?? collectionPaperName(paper));
  const base = read ?? fileTitle;
  const patterned = kangarooContests.has(contest) || contest === "SEAMO";
  return { title: distinctTitle(base, takenTitles, patterned || /Paper [A-F]$/.test(base)), ...(read ? {} : { fromFile: true as const }) };
}

/** A second paper of the same name is numbered: "Grade 4 2020 Heat Round Paper 2"; "PAPER C 2021 (2)" where names follow their own pattern. */
function distinctTitle(title: string, taken: string[], brackets: boolean): string {
  const numbers = taken.flatMap(other => {
    if (other === title) return [1];
    const rest = other.startsWith(`${title} `) ? /^(?:Paper (\d+)|\((\d+)\))$/.exec(other.slice(title.length + 1)) : null;
    return rest ? [Number(rest[1] ?? rest[2])] : [];
  });
  if (!numbers.length) return title;
  const next = Math.max(...numbers) + 1;
  return brackets ? `${title} (${next})` : `${title} Paper ${next}`;
}
