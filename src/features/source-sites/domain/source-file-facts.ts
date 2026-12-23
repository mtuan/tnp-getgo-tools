import { levelFromLabel, safeDecode, yearFromLabel } from "../../source-pdf-sync/domain/source-pdf-sync.js";

/**
 * The contest, year and level a source file's name, label, URL or saved path names, for every source site:
 * "Seamo_X_2023_Paper_B.pdf" → SEAMO 2023 paper-b, "Đề thi ITMC lớp 5 2019" → ITMC 2019 grade-5.
 *
 * Levels use one slug form for scanned and folder files alike: "paper-b", "grade-5", "grade-3-4", "level-2", and
 * the Kangaroo level names ("benjamin") for Kangaroo contests.
 */
export interface SourceFileFacts { contest?: string; year?: number; level?: string }

/** Contests in the order they are tried (a year may run into the name: "ITMC2019"): the Kangaroo family's specific contests before Kangaroo (IKMC) itself. */
const contestRules: Array<{ pattern: RegExp; name: string | ((match: RegExpExecArray) => string) }> = [
  { pattern: / (?:iksc|kangaroo science)(?=[ \d])/, name: "IKSC" },
  { pattern: / (?:iklc|kangaroo linguistic)(?=[ \d])/, name: "IKLC" },
  { pattern: / hippo(?=[ \d])/, name: "Hippo" },
  { pattern: / teen ?eagle (?:(english)|(maths?) )?/, name: match => match[1] ? "TeenEagle English" : match[2] ? "TeenEagle Maths" : "TeenEagle" },
  { pattern: / (?:ikmc|kangaroo|kangourou|kanguru|kaenguru|canguro|kengur\w*)(?=[ \d])/, name: "IKMC" },
  { pattern: / seamo(?=[ \d])/, name: "SEAMO" },
  { pattern: / sasmo(?=[ \d])/, name: "SASMO" },
  { pattern: / hkimo(?=[ \d])/, name: "HKIMO" },
  { pattern: / itmc(?=[ \d])/, name: "ITMC" },
  { pattern: / timo(?=[ \d])/, name: "TIMO" },
  { pattern: / imas(?=[ \d])/, name: "IMAS" },
  { pattern: / asmo(?=[ \d])/, name: "ASMO" },
  { pattern: / simoc(?=[ \d])/, name: "SIMOC" },
  { pattern: / apmops(?=[ \d])/, name: "APMOPS" },
  { pattern: / (?:big bay bei|bbb)(?=[ \d])/, name: "Big Bay Bei" },
  { pattern: / fmo(?=[ \d])/, name: "FMO" },
  { pattern: / violympic(?=[ \d])/, name: "Violympic" },
  { pattern: / amo(?=[ \d])/, name: "AMO" },
  { pattern: / aime(?=[ \d])/, name: "AIME" },
  { pattern: / mathcounts(?=[ \d])/, name: "MathCounts" },
  { pattern: / amc ?(8|10|12)?(?=[ \d])/, name: match => match[1] ? `AMC ${match[1]}` : "AMC" },
];

const kangarooContests = new Set(["IKMC", "IKSC", "IKLC"]);

/**
 * Lower-case words separated by single spaces, accents and URL escapes removed and separators ("_", "-", ".", "/")
 * turned into spaces: "Đề_thi-ITMC_Lớp5" → " de thi itmc lop5 ". Letters and digits run together ("lop5", "g5") stay.
 */
function words(value: string): string {
  const text = safeDecode(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase();
  return ` ${text.replace(/\.(?:pdf|docx?|zip)\b/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
}

/** The contest a text names, e.g. "SEAMO" for "Seamo_X_2023_Paper_B.pdf". */
export function contestFromText(value: string): string | undefined {
  const text = words(value);
  for (const rule of contestRules) {
    const match = rule.pattern.exec(text);
    if (match) return typeof rule.name === "string" ? rule.name : rule.name(match);
  }
  return undefined;
}

/** A grade, or "3-4" for two adjacent grades. */
const gradeSlug = (first: number, second?: number) =>
  first < 1 || first > 12 ? undefined : `grade-${first}${second && second === first + 1 && second <= 12 ? `-${second}` : ""}`;

/**
 * The level a text names: Paper / Bảng A–F (and "SEAMO A"), Grade / Lớp / Khối / Class / Primary N (and N–M for two grades), "G5",
 * Secondary / Sec N (grade N + 6), Level N. For a Kangaroo contest the Kangaroo level names come first.
 */
export function levelFromText(value: string, contest?: string): string | undefined {
  if (contest && kangarooContests.has(contest)) {
    const kangaroo = levelFromLabel(value);
    if (kangaroo) return kangaroo;
  }
  const text = words(value);
  // "Paper_A2020" runs the year into the letter; SEAMO papers are also named by the bare letter ("Đề_SEAMO_A_2023").
  const paper = / (?:paper|bang) ?([a-f])(?=[ \d])/.exec(text) ?? (contest === "SEAMO" ? / seamo (?:x )?([a-f])(?=[ \d])/.exec(text) : null);
  if (paper) return `paper-${paper[1]}`;
  const grade = / (?:grade|lop|khoi|class|primary|g)(?: ?(\d{1,2}))(?: (?:va |and |to )?(\d{1,2}))? /.exec(text);
  if (grade?.[1]) {
    const slug = gradeSlug(Number(grade[1]), grade[2] ? Number(grade[2]) : undefined);
    if (slug) return slug;
  }
  const secondary = / (?:secondary|sec) ?(\d) /.exec(text);
  if (secondary) return gradeSlug(Number(secondary[1]) + 6);
  const level = / (?:level|cap do) ?(\d{1,2}|[a-f]) /.exec(text);
  if (level) return `level-${level[1]}`;
  return undefined;
}

/**
 * What a file's texts say, each fact from the first text that names it: pass the most telling first (label or
 * title, file name, URL, saved path). `site`: the site's name and folder, whose contest is used only when no file
 * text names one (a site given to one contest, such as "SEAMO papers" or "itmc.vn").
 */
export function sourceFileFacts(texts: Array<string | undefined>, site: Array<string | undefined> = []): SourceFileFacts {
  const known = texts.filter((text): text is string => Boolean(text));
  let contest: string | undefined;
  for (const text of known) if ((contest = contestFromText(text))) break;
  if (!contest) for (const text of site) if (text && (contest = contestFromText(text))) break;
  let year: number | undefined;
  for (const text of known) if ((year = yearFromLabel(text) ?? undefined)) break;
  let level: string | undefined;
  for (const text of known) if ((level = levelFromText(text, contest))) break;
  return { ...(contest ? { contest } : {}), ...(year ? { year } : {}), ...(level ? { level } : {}) };
}

/** Fills the contest, year and level an item lacks from its texts; values already set are kept. Returns the item. */
export function fillSourceFileFacts<T extends SourceFileFacts>(item: T, texts: Array<string | undefined>, site: Array<string | undefined> = []): T {
  if (item.contest && item.year && item.level) return item;
  const facts = sourceFileFacts(texts, site);
  // The level is read for the item's own contest when it has one (Kangaroo level names apply to Kangaroo contests only).
  const contest = item.contest || facts.contest;
  if (!item.contest && contest) item.contest = contest;
  if (!item.year && facts.year) item.year = facts.year;
  if (!item.level) {
    const level = contest === facts.contest ? facts.level : texts.map(text => text && levelFromText(text, contest)).find(Boolean);
    if (level) item.level = level;
  }
  return item;
}
