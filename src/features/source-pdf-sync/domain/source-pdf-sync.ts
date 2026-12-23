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
    const shown = viewedFile(href);
    if (shown) links.push({ href: shown, text });
  }
  // Documents shown inside the page (a PDF viewer in an <iframe>, an <embed> or <object>) are links too.
  for (const match of html.matchAll(/<(iframe|frame|embed|object)\b([^>]*)>/gi)) {
    const rawSource = new RegExp(`\\b${match[1].toLowerCase() === "object" ? "data" : "src"}\\s*=\\s*(["'])(.*?)\\1`, "i").exec(match[2])?.[2];
    if (!rawSource) continue;
    let href: string;
    try { href = new URL(decodeEntities(rawSource).trim(), base).toString(); } catch { continue; }
    if (!/^https?:/.test(href)) continue;
    const title = /\btitle\s*=\s*(["'])(.*?)\1/i.exec(match[2])?.[2];
    const text = title ? decodeEntities(title).replace(/\s+/g, " ").trim() : "";
    links.push({ href: viewedFile(href) ?? href, text });
  }
  return links;
}

/** Query parameters a document viewer takes the address of the file it shows in. */
const viewerParameters = ["file", "url", "src", "doc", "pdf", "document", "path"];

/**
 * The file a viewer link shows, e.g. https://site/pdfjs/web/viewer.html?file=https://site/uploads/paper.pdf or
 * https://docs.google.com/viewer?url=…: the file's address, resolved against the viewer's, or undefined when the
 * link is no viewer.
 */
export function viewedFile(href: string): string | undefined {
  let url: URL;
  try { url = new URL(href); } catch { return undefined; }
  for (const name of viewerParameters) {
    const value = url.searchParams.get(name)?.trim();
    if (!value) continue;
    try {
      const file = new URL(value, url);
      // Only an address that names a file (".pdf", ".docx"…), not a page: share buttons pass page addresses the same way.
      if (/^https?:$/.test(file.protocol) && file.href !== url.href && /\.(?!(?:html?|php|aspx?|jsp)$)[a-z0-9]{1,5}$/i.test(file.pathname)) return file.href;
    } catch { /* not an address */ }
  }
  return undefined;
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

export interface ExistingV3Quiz { topicId: string; quizId: string; title: string; year?: number; sourceSha256?: string }
/**
 * A downloaded paper that can become a V3 quiz. `contest` is its sources/ folder ("ikmc", "iksc", "iklc", …;
 * "ikmc" when absent). `level` is a Kangaroo level or any other level slug; without one the paper goes to the
 * contest's single topic. Without a year (an undated paper) it gets no year. `generic`: a file of a generic (non-contest) site. An undated or
 * generic paper takes its quiz id from its file name and its title from its link text.
 */
export interface ArchivePaper { contest?: string; year?: number; level?: string;
  /** The contest's round the paper is for, as contest-rounds keys it ("SEAMO X", "Final"); absent for the main round. */
  round?: string; site: SourcePdfSite; file: string; sha256: string; title?: string; label?: string; generic?: boolean }

/** A level with its round, for ids and titles: Paper B of "SEAMO X" → "x-paper-b"; Grade 4 of "Final" → "final-grade-4". */
export function archiveRoundLevel(contest: string | undefined, level: string | undefined, round: string | undefined) {
  const slug = (round ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(new RegExp(`^${(contest || "ikmc").toLowerCase()}-`), "").replace(/^-+|-+$/g, "");
  return [slug, level].filter(Boolean).join("-") || undefined;
}

/**
 * The V3 topic a contest level goes to: "ikmc-main-benjamin", "iksc-main-cadet", or "hippo-main" without a level. A round
 * other than the main one has topics of its own: "seamo-main-x-paper-b".
 */
export function archiveTopicId(contest: string | undefined, level: string | undefined, round?: string) {
  const own = archiveRoundLevel(contest, level, round);
  return `${contest || "ikmc"}-main${own ? `-${own}` : ""}`;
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
/**
 * An answer key or worked solutions of a generic site's paper, by its file name or link text: "dap-an-de-…",
 * "loi-giai-de-…", "TẢI ĐÁP ÁN – …". A paper that only comes with its solutions ("de-…-co-loi-giai") is not one.
 */
export function isAnswerKeyFile(file: string, label?: string, contest = "") {
  const name = (file.split(/[\\/]/).pop() ?? "").toLowerCase().replace(/^other-/, "");
  const stem = contest && name.startsWith(`${contest.toLowerCase()}-`) ? name.slice(contest.length + 1) : name;
  const text = (label ?? "").normalize("NFC").toLowerCase();
  return /^(?:dap-an|loi-giai|answers?|solutions?)[-_]/.test(stem) || /^(?:tải\s+)?(?:đáp án|lời giải)\b/u.test(text);
}

/** The id part of an undated or generic paper, from its file name: "undated/other-mathx-vn-1.pdf" → "1" (contest and "other-" prefixes dropped). */
function undatedStem(file: string, contest: string) {
  const name = (file.split(/[\\/]/).pop() ?? "").replace(/\.[^.]+$/, "").toLowerCase();
  const slug = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const short = slug.replace(/^other-/, "").replace(new RegExp(`^${contest.replace(/[^a-z0-9-]/g, "")}-`), "").slice(0, 60).replace(/-+$/, "");
  return short || "paper";
}

/** "de-luyen-tap-toan-9" → "De Luyen Tap Toan 9" for an undated or generic paper without a title. */
function stemTitle(stem: string) {
  return stem.split("-").filter(Boolean).map(word => word[0].toUpperCase() + word.slice(1)).join(" ");
}

/** An undated or generic paper's link text as its title, unless it is only a download button ("TẢI 10 ĐỀ (PDF)", "Download"). */
function undatedTitle(label: string | undefined) {
  const text = label?.trim();
  return text && !/^(tải|tai|download)\b|\(pdf\)|^pdf$/i.test(text) ? text : undefined;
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
  const level = archiveRoundLevel(contest, paper.level, paper.round);
  const topicId = archiveTopicId(contest, paper.level, paper.round);
  const sameFile = existing.find((quiz) => quiz.sourceSha256 === paper.sha256);
  if (sameFile) return { skip: `already in V3 as ${sameFile.topicId}/${sameFile.quizId} (same PDF)`, matches: [sameFile] };
  const euro = paper.site === "matematica-pt";
  // A paper with its own title is a distinct paper (several exams of one level and year), never an edition of another.
  const dated = Number.isInteger(paper.year);
  // A contest paper fills its level-and-year slot. A generic site's file (mathx.vn, codemath.vn, …) is its own quiz
  // even when others carry the same year, and so is an undated paper.
  const slotted = dated && !paper.generic;
  const sameSlot = paper.title || !slotted ? [] : existing.filter((quiz) => quiz.topicId === topicId && quiz.year === paper.year)
    .filter((quiz) => euro ? quizEdition(quiz.title) === "euro" : !otherEditions.has(quizEdition(quiz.title).split(" ")[0] ?? ""));
  if (sameSlot.length) return { skip: `V3 already has ${sameSlot.map((quiz) => `"${quiz.title}"`).join(", ")} for this level and year`, matches: sameSlot };
  // IKMC quizzes keep their established "Benjamin 2020" titles; other contests name the contest too.
  const name = [contest === "ikmc" ? "" : contest.toUpperCase(), level ? archiveLevelTitle(level) : ""].filter(Boolean).join(" ");
  const stem = undatedStem(paper.file, contest);
  const title = paper.title?.trim() || (slotted ? `${name} ${paper.year}${euro ? " Euro" : ""}` : undatedTitle(paper.label) ?? `${name} ${stemTitle(stem)}`).trim();
  const base = [contest, level, slotted ? String(paper.year) : stem].filter(Boolean).join("-") + (euro ? "-euro" : "");
  let quizId = base;
  for (let suffix = 2; takenIds.has(`${topicId}/${quizId}`); suffix += 1) quizId = `${base}-${suffix}`;
  takenIds.add(`${topicId}/${quizId}`);
  return { import: { topicId, quizId, title } };
}
