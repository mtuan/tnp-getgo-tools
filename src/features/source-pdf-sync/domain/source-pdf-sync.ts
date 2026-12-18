/** Kangaroo (IKMC) levels as used by the ikmc-main-<level> topics. */
export const kangarooLevels = ["pre-ecolier", "ecolier", "benjamin", "cadet", "junior", "student"] as const;
export type KangarooLevel = typeof kangarooLevels[number];

export type SourcePdfSite = "kangaroo-pakistan" | "matematica-pt";

export const sourcePdfSites = {
  kangarooPakistanIndex: "https://ikmc.kangaroo.org.pk/past_papers/3162",
  matematicaIndex: "https://www.matematica.pt/en/useful/kangaroo-questions.php",
} as const;

export type SourcePaperKind = KangarooLevel | "answers" | "other";
export interface SourcePaper { site: SourcePdfSite; year: number; level: SourcePaperKind; url: string; label: string }

export interface HtmlLink { href: string; text: string }

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", "#39": "'", nbsp: " " };

const decodeEntities = (value: string) => value.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_all, name: string) => entities[name]);

/**
 * Every <a href> on a page with its text, resolved against the page's <base href> when it has one. A link's
 * text ends at its </a> or at the next <a>, so one unclosed anchor cannot swallow the links after it.
 */
export function extractLinks(html: string, baseUrl: string): HtmlLink[] {
  let base = baseUrl;
  const baseHref = /<base\b[^>]*?href\s*=\s*(["'])(.*?)\1/i.exec(html)?.[2];
  if (baseHref) try { base = new URL(decodeEntities(baseHref.trim()), baseUrl).toString(); } catch { /* keep the page URL */ }
  const links: HtmlLink[] = [];
  for (const match of html.matchAll(/<a\b([^>]*)>/gi)) {
    const rawHref = /\bhref\s*=\s*(["'])(.*?)\1/i.exec(match[1])?.[2];
    if (rawHref === undefined) continue;
    let href: string;
    try { href = new URL(decodeEntities(rawHref).trim(), base).toString(); } catch { continue; }
    const start = match.index! + match[0].length;
    const ends = [html.slice(start).search(/<\/a\s*>/i), html.slice(start).search(/<a\b/i)].filter(index => index >= 0);
    const inner = html.slice(start, start + (ends.length ? Math.min(...ends) : 0));
    const text = decodeEntities(inner.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    links.push({ href, text });
  }
  return links;
}

export function levelFromTopicId(topicId: string): KangarooLevel | null {
  const match = /^ikmc-main-(.+)$/.exec(topicId);
  return match && (kangarooLevels as readonly string[]).includes(match[1]) ? match[1] as KangarooLevel : null;
}

/** Decodes %-escapes, keeping the text as it is when it holds a bare "%" ("miễn phí 100%"). */
export function safeDecode(value: string): string {
  try { return decodeURIComponent(value); } catch { return value; }
}

/** Reads a level from a label such as "Class 7-8_IKMC 2005", "CLASS 11, 12 & 13", "2025_Kadett.pdf" or "Pre-Ecolier". */
export function levelFromLabel(value: string): KangarooLevel | null {
  const text = safeDecode(value).toLowerCase();
  if (/answer|solution|key|result|poster|form|roll/.test(text.replace(/\.pdf.*$/, "").split("/").pop() ?? text)) return null;
  const grades = /(?:class|grade|klasse)\s*(\d{1,2})\s*(?:-|–|,|&|and|to)\s*(\d{1,2})/.exec(text);
  if (grades) {
    const first = Number(grades[1]);
    if (first <= 2) return "pre-ecolier";
    if (first <= 4) return "ecolier";
    if (first <= 6) return "benjamin";
    if (first <= 8) return "cadet";
    if (first <= 10) return "junior";
    return "student";
  }
  if (/pre[-_ ]?ecolier|preecolier|felix/.test(text)) return "pre-ecolier";
  if (/ecolier/.test(text)) return "ecolier";
  if (/benjamin/.test(text)) return "benjamin";
  if (/cadet|kadett/.test(text)) return "cadet";
  if (/junior/.test(text)) return "junior";
  if (/student/.test(text)) return "student";
  return null;
}

export function yearFromLabel(value: string): number | null {
  const years = [...safeDecode(value).matchAll(/(?<!\d)(20[0-4]\d|199\d)(?!\d)/g)].map((match) => Number(match[1]));
  return years.length ? years[0] : null;
}

export function isPdfHref(href: string): boolean {
  try { return new URL(href).pathname.toLowerCase().endsWith(".pdf"); } catch { return false; }
}

/** Kangaroo Pakistan index: one "IKMC <year>" link per year page. */
export function kangarooPakistanYearPages(html: string, baseUrl: string): Array<{ year: number; url: string }> {
  const pages = new Map<number, string>();
  for (const link of extractLinks(html, baseUrl)) {
    if (!/\/docs\/\d+/.test(new URL(link.href).pathname)) continue;
    const year = yearFromLabel(link.text);
    if (year && !pages.has(year)) pages.set(year, link.href);
  }
  return [...pages].map(([year, url]) => ({ year, url })).sort((a, b) => a.year - b.year);
}

/** Archive path, relative to the quizzes repository: sources/ikmc/<year>/<level>-<site>.pdf. */
export function archiveRelativePath(paper: SourcePaper): string {
  const site = paper.site === "kangaroo-pakistan" ? "pakistan" : "matematica";
  const name = paper.level === "other"
    ? `other-${site}-${(safeDecode(new URL(paper.url).pathname.split("/").pop() ?? "file.pdf")).replace(/[^A-Za-z0-9._-]+/g, "_")}`
    : `${paper.level}-${site}.pdf`;
  return ["sources", "ikmc", String(paper.year), name].join("/");
}

/** PDF links on a page, classified by level (or answers/other) and year. `defaultYear` is used when a label has no year. */
export function classifyPdfLinks(html: string, baseUrl: string, site: SourcePdfSite, defaultYear?: number): SourcePaper[] {
  const papers: SourcePaper[] = [];
  for (const link of extractLinks(html, baseUrl)) {
    if (!isPdfHref(link.href)) continue;
    const fileName = new URL(link.href).pathname.split("/").pop() ?? "";
    const level: SourcePaperKind = levelFromLabel(link.text) ?? levelFromLabel(fileName)
      ?? (/answer|solution|key/i.test(`${link.text} ${fileName}`) ? "answers" : "other");
    const year = yearFromLabel(link.text) ?? defaultYear ?? yearFromLabel(fileName);
    if (!year) continue;
    papers.push({ site, year, level, url: link.href, label: link.text || fileName });
  }
  return papers;
}

export interface QuizSourceTarget { topicId: string; quizId: string; title: string; year: number; level: KangarooLevel; euro: boolean }

export type PaperChoice = { paper: SourcePaper } | { skip: string };

/**
 * Euro quizzes take the matematica.pt paper. Other quizzes take Kangaroo Pakistan first,
 * then matematica.pt.
 */
export function choosePaper(target: QuizSourceTarget, papers: SourcePaper[]): PaperChoice {
  const matches = papers.filter((paper) => paper.year === target.year && paper.level === target.level);
  const order: SourcePdfSite[] = target.euro ? ["matematica-pt"] : ["kangaroo-pakistan", "matematica-pt"];
  for (const site of order) {
    const found = matches.filter((paper) => paper.site === site);
    const unique = [...new Map(found.map((paper) => [paper.url, paper])).values()];
    if (unique.length === 1) return { paper: unique[0] };
    if (unique.length > 1) return { skip: `${unique.length} ${site} papers match ${target.level} ${target.year}: ${unique.map((paper) => paper.label).join(", ")}` };
  }
  return { skip: target.euro ? `matematica.pt has no ${target.level} ${target.year} paper` : `no site has a ${target.level} ${target.year} paper` };
}

export function isPdfBytes(data: Uint8Array): boolean {
  return data.byteLength > 1_000 && Buffer.from(data.subarray(0, 5)).toString("latin1") === "%PDF-";
}

/* ---------- Archive → V3 import planning ---------- */

export const kangarooLevelTitles: Record<KangarooLevel, string> = {
  "pre-ecolier": "PreEcolier", ecolier: "Ecolier", benjamin: "Benjamin", cadet: "Cadet", junior: "Junior", student: "Student",
};

/** The edition words a quiz title carries after its year, e.g. "Cadet 2020 Euro" → "euro"; "Cadet 2020" → "". */
export function quizEdition(title: string): string {
  const after = /(?<!\d)(?:19|20)\d\d(?!\d)(.*)$/.exec(title)?.[1] ?? "";
  return after.replace(/\(\d+\)/g, " ").replace(/[^A-Za-z ]+/g, " ").trim().toLowerCase().replace(/\s+/g, " ");
}

/** Editions that are clearly a different paper from Kangaroo Pakistan's international paper. */
const otherEditions = new Set(["euro", "usa", "mock"]);

export interface ExistingV3Quiz { topicId: string; quizId: string; title: string; year: number; sourceSha256?: string }
/**
 * A downloaded paper that can become a V3 quiz. `contest` is its sources/ folder ("ikmc", "iksc", "iklc", …;
 * "ikmc" when absent). `level` is a Kangaroo level or any other level slug; without one the paper goes to the
 * contest's single topic.
 */
export interface ArchivePaper { contest?: string; year: number; level?: string; site: SourcePdfSite; file: string; sha256: string; title?: string }

/** The V3 topic a contest level goes to: "ikmc-main-benjamin", "iksc-main-cadet", or "hippo-main" without a level. */
export function archiveTopicId(contest: string | undefined, level: string | undefined) {
  return `${contest || "ikmc"}-main${level ? `-${level}` : ""}`;
}

/** The content-v3 folder that holds a contest's topics: IKMC, IKSC, … */
export function archiveContestFolder(contest: string | undefined) {
  return (contest || "ikmc").toUpperCase();
}

/** "Benjamin", "Pre Ecolier"-style title of a level slug; Kangaroo levels keep their established spelling. */
export function archiveLevelTitle(level: string) {
  return (kangarooLevelTitles as Record<string, string>)[level]
    ?? level.split(/[-_\s]+/).filter(Boolean).map(word => word[0].toUpperCase() + word.slice(1)).join(" ");
}
/** `matches`: the V3 quizzes that already cover the paper. */
export type ArchiveImportPlan = { import: { topicId: string; quizId: string; title: string } } | { skip: string; matches: ExistingV3Quiz[] };

/**
 * Decides whether an archive paper becomes a new V3 quiz. Skips it when a V3 quiz already holds the same PDF,
 * or when a V3 quiz of the same level and year could be the same paper (any edition for a Euro paper named
 * "Euro"; for a Kangaroo Pakistan paper, any edition except Euro, USA or Mock).
 */
export function planArchiveImport(paper: ArchivePaper, existing: ExistingV3Quiz[], takenIds: Set<string>): ArchiveImportPlan {
  const contest = paper.contest || "ikmc";
  const topicId = archiveTopicId(contest, paper.level);
  const sameFile = existing.find((quiz) => quiz.sourceSha256 === paper.sha256);
  if (sameFile) return { skip: `already in V3 as ${sameFile.topicId}/${sameFile.quizId} (same PDF)`, matches: [sameFile] };
  const euro = paper.site === "matematica-pt";
  // A paper with its own title is a distinct paper (several exams of one level and year), never an edition of another.
  const sameSlot = paper.title ? [] : existing.filter((quiz) => quiz.topicId === topicId && quiz.year === paper.year)
    .filter((quiz) => euro ? quizEdition(quiz.title) === "euro" : !otherEditions.has(quizEdition(quiz.title).split(" ")[0] ?? ""));
  if (sameSlot.length) return { skip: `V3 already has ${sameSlot.map((quiz) => `"${quiz.title}"`).join(", ")} for this level and year`, matches: sameSlot };
  // IKMC quizzes keep their established "Benjamin 2020" titles; other contests name the contest too.
  const name = [contest === "ikmc" ? "" : contest.toUpperCase(), paper.level ? archiveLevelTitle(paper.level) : ""].filter(Boolean).join(" ");
  const title = paper.title?.trim() || `${name} ${paper.year}${euro ? " Euro" : ""}`.trim();
  const base = [contest, paper.level, String(paper.year)].filter(Boolean).join("-") + (euro ? "-euro" : "");
  let quizId = base;
  for (let suffix = 2; takenIds.has(`${topicId}/${quizId}`); suffix += 1) quizId = `${base}-${suffix}`;
  takenIds.add(`${topicId}/${quizId}`);
  return { import: { topicId, quizId, title } };
}
