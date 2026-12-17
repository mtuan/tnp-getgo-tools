import { extractLinks, levelFromLabel, yearFromLabel, type SourcePaperKind } from "../../source-pdf-sync/domain/source-pdf-sync.js";

/**
 * How a site's links become archive files. "kangaroo" files are named and classified by Kangaroo level
 * (sources/<folder>/<year>/<level>-<tag>.pdf) so the V3 archive import can convert them; "generic" files keep
 * their own name under sources/<folder>/<year or undated>/.
 */
export type SourceSiteClassification = "kangaroo" | "generic";

/** A scan lists files without downloading them: `found` links, of which `notDownloaded` are not stored yet. */
export interface SourceSiteScanSummary { at: string; found: number; notDownloaded: number; error?: string }

/** The files a site's last scan listed, kept in sources/site-scans/<site id>.json until the next scan. */
export interface SourceSiteScanResult { siteId: string; scannedAt: string; files: FoundSourceFile[] }

/**
 * "web": a site Tools scans and downloads from. "folder": a local folder under sources/ that already holds the
 * papers; it has no address, scan or download, and Refresh lists the PDFs put in it.
 */
export type SourceSiteKind = "web" | "folder";

export interface SourceSite {
  id: string;
  name: string;
  /** "web" when absent. */
  kind?: SourceSiteKind;
  /** The page a scan starts from; "" for a local folder. */
  url: string;
  /** A regular expression; links on the start page whose URL matches are opened one level down and scanned too. */
  followPattern?: string;
  /** "browser" opens the start page in a hidden browser window, for pages that build their links with JavaScript. */
  render?: "html" | "browser";
  /** Browser pages only: a regular expression for the text of buttons to click before reading links, e.g. "^All years". */
  revealClick?: string;
  /** A regular expression; links whose URL matches are downloaded even without a file extension (the server names the file). */
  downloadPattern?: string;
  /** File extensions to download, lowercase, without the dot. */
  fileTypes: string[];
  /** Seconds to wait between two downloads from this site, for sites that refuse fast requests. Default 1.5. */
  downloadDelaySeconds?: number;
  /** Archive folder relative to sources/, e.g. "ikmc". Its index.json lists every stored file. */
  folder: string;
  classification: SourceSiteClassification;
  /** The `site` value written in index.json entries; defaults to the id. */
  indexSite: string;
  notes?: string;
  lastScan?: SourceSiteScanSummary;
}

export type SourceSiteInput = Pick<SourceSite, "kind" | "name" | "url" | "followPattern" | "render" | "revealClick" | "downloadPattern" | "downloadDelaySeconds" | "fileTypes" | "folder" | "classification" | "notes">;

/** Sites present before sources/sites.json existed. Their index.json `site` values match the existing archive. */
export const seededSourceSites: SourceSite[] = [
  {
    id: "kangaroo-pakistan", name: "Kangaroo Pakistan past papers", url: "https://ikmc.kangaroo.org.pk/past_papers/3162",
    followPattern: "/docs/\\d+", fileTypes: ["pdf"], folder: "ikmc", classification: "kangaroo", indexSite: "pakistan",
  },
  {
    id: "matematica-pt", name: "matematica.pt Kangaroo questions", url: "https://www.matematica.pt/en/useful/kangaroo-questions.php",
    fileTypes: ["pdf"], folder: "ikmc", classification: "kangaroo", indexSite: "matematica",
  },
  {
    id: "kangaroopakistan-org", name: "Kangaroo Pakistan (kangaroopakistan.org)", url: "https://kangaroopakistan.org/past-papers",
    render: "browser", revealClick: "^All years", downloadPattern: "/past-papers/\\d+/(answer-key/)?download$",
    fileTypes: ["pdf", "docx"], folder: "ikmc", classification: "kangaroo", indexSite: "kangaroopakistan",
    notes: "IKMC, IKSC, IKLC, Hippo and TeenEagle papers with answer keys; the list is built with JavaScript.",
  },
];

export const kangarooArchiveFolder = "ikmc";

export const sourceSiteFileTypes = ["pdf", "docx", "doc", "zip"] as const;

/** One file in an archive folder's index.json. `file` is relative to sources/<folder>, or to the repository. */
export interface SourceArchiveIndexEntry {
  year?: number; level?: string; site: string; url: string; file: string; bytes: number;
  sha256?: string; label?: string; downloadedAt?: string;
  /** Other URLs that served the same bytes; they are never downloaded again. */
  aliases?: string[];
  /** Other sites (index `site` values) that serve this same file. */
  alsoFrom?: string[];
  /** The contest a mixed-contest site lists the file under, e.g. "IKSC". */
  contest?: string;
  /** The quiz title for a paper added by hand (e.g. "Grade 2 Exam 1"). Such a paper is its own quiz even when
   * another paper has the same level and year. */
  title?: string;
}

export interface FoundSourceFile {
  url: string; label: string;
  /** "" until the download names the file, for links matched by a download pattern. */
  extension: string;
  year?: number; level?: SourcePaperKind;
  /** For an answer key, the level it answers. */
  answersFor?: SourcePaperKind;
  contest?: string;
}

/** A link read from a page rendered in a browser, with the text of the card and the section around it. */
export interface RenderedLink { href: string; text: string; context: string; section: string }

export const slugify = (value: string) => value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

export function fileExtension(url: string): string {
  try {
    const name = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
    return /\.([a-z0-9]{1,5})$/i.exec(name)?.[1].toLowerCase() ?? "";
  } catch { return ""; }
}

/** Download links of the requested types on one page. `defaultYear` comes from the link that led to the page. */
type ScanRule = Pick<SourceSite, "fileTypes" | "classification" | "downloadPattern">;

/** The extension of a link to download, "" for a download-pattern link without one, or null when it is not a file. */
function downloadExtension(href: string, site: ScanRule): string | null {
  const extension = fileExtension(href);
  if (extension && site.fileTypes.includes(extension)) return extension;
  if (site.downloadPattern && new RegExp(site.downloadPattern, "i").test(new URL(href).pathname)) return "";
  return null;
}

export function findSiteFiles(html: string, pageUrl: string, site: ScanRule, defaultYear?: number): FoundSourceFile[] {
  const found: FoundSourceFile[] = [];
  for (const link of extractLinks(html, pageUrl)) {
    const extension = downloadExtension(link.href, site);
    if (extension === null) continue;
    const fileName = decodeURIComponent(new URL(link.href).pathname.split("/").pop() ?? "");
    const year = yearFromLabel(link.text) ?? defaultYear ?? yearFromLabel(fileName) ?? undefined;
    const level: SourcePaperKind | undefined = site.classification === "kangaroo"
      ? levelFromLabel(link.text) ?? levelFromLabel(fileName) ?? (/answer|solution|key/i.test(`${link.text} ${fileName}`) ? "answers" : "other")
      : undefined;
    found.push({ url: link.href, label: link.text || fileName, extension, year, level });
  }
  return [...new Map(found.map(file => [file.url, file])).values()];
}

const contestPattern = /\b(IKMC|IKSC|IKLC|Hippo|TeenEagle\s+(?:English|Maths?))\b/i;
const answerPattern = /answer|solution|\bkey\b/i;

/**
 * Files among the links of a browser-rendered page. A link labelled only "Paper" or "Answer Key" takes its
 * year, level and contest from its card (`context`) and the section around it.
 */
export function findRenderedSiteFiles(links: RenderedLink[], site: ScanRule): FoundSourceFile[] {
  const found = new Map<string, FoundSourceFile>();
  for (const link of links) {
    let extension: string | null;
    try { extension = downloadExtension(link.href, site); } catch { continue; }
    if (extension === null || found.has(link.href)) continue;
    const fileName = decodeURIComponent(new URL(link.href).pathname.split("/").pop() ?? "");
    const year = yearFromLabel(link.text) ?? yearFromLabel(link.context) ?? yearFromLabel(link.section) ?? undefined;
    const contest = contestPattern.exec(link.context)?.[1].replace(/\s+/g, " ") ?? contestPattern.exec(link.text)?.[1];
    const answers = answerPattern.test(link.text);
    const cardLevel = site.classification === "kangaroo" ? levelFromLabel(link.context.replace(/answer|solution|\bkey\b/gi, " ")) ?? undefined : undefined;
    const level: SourcePaperKind | undefined = site.classification !== "kangaroo" ? undefined
      : answers ? "answers" : levelFromLabel(link.text) ?? cardLevel ?? levelFromLabel(fileName) ?? "other";
    const card = link.context.replace(/\s+/g, " ").trim().slice(0, 80);
    found.set(link.href, {
      url: link.href, label: [card || link.text, link.text && card.includes(link.text) ? "" : link.text].filter(Boolean).join(" · "),
      extension, year, level, ...(answers && cardLevel ? { answersFor: cardLevel } : {}), ...(contest ? { contest } : {}),
    });
  }
  return [...found.values()];
}

/** The archive folder (under sources/) a file goes to: a Kangaroo site's papers from another contest get that contest's folder. */
export function archiveFolderFor(file: Pick<FoundSourceFile, "contest">, site: Pick<SourceSite, "folder" | "classification">): string {
  if (site.classification !== "kangaroo" || !file.contest || /^ikmc$/i.test(file.contest)) return site.folder;
  return slugify(file.contest);
}

/** Links on the start page to open and scan one level down, each with the year its text names. */
export function followLinks(html: string, pageUrl: string, pattern: string | undefined): Array<{ url: string; year?: number }> {
  if (!pattern) return [];
  const matcher = new RegExp(pattern, "i");
  const start = new URL(pageUrl);
  const pages = new Map<string, number | undefined>();
  for (const link of extractLinks(html, pageUrl)) {
    const url = new URL(link.href);
    url.hash = "";
    if (url.host !== start.host || !matcher.test(url.pathname + url.search) || fileExtension(url.href)) continue;
    if (!pages.has(url.href)) pages.set(url.href, yearFromLabel(link.text) ?? undefined);
  }
  return [...pages].map(([url, year]) => ({ url, year }));
}

const safeName = (value: string) => value.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "") || "file";

/** Where a found file is stored, relative to sources/<folder>. */
export function archiveFileName(file: FoundSourceFile, site: Pick<SourceSite, "classification" | "indexSite">, downloadName?: string): string {
  const original = safeName(downloadName ?? decodeURIComponent(new URL(file.url).pathname.split("/").pop() ?? `file.${file.extension}`));
  const year = file.year ? String(file.year) : "undated";
  if (site.classification !== "kangaroo" || !file.level || file.level === "other") return `${year}/other-${site.indexSite}-${original}`;
  const kind = file.level === "answers" && file.answersFor ? `${file.answersFor}-answers` : file.level;
  return `${year}/${kind}-${site.indexSite}.${file.extension}`;
}

/** Validates a site from the editor; the id is derived from the name on create. */
export function parseSourceSiteInput(value: unknown): SourceSiteInput {
  const input = (value ?? {}) as Record<string, unknown>;
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name) throw new Error("Enter a name for the site.");
  if (input.kind === "folder") {
    const folder = typeof input.folder === "string" ? input.folder.trim().replace(/^\/+|\/+$/g, "") : "";
    if (!/^[a-z0-9][a-z0-9._-]*$/i.test(folder)) throw new Error("The folder must be one folder name under sources/, such as seamo.");
    if (folder === kangarooArchiveFolder) throw new Error(`sources/${kangarooArchiveFolder} belongs to the Kangaroo sites; choose another folder.`);
    const notes = typeof input.notes === "string" && input.notes.trim() ? input.notes.trim() : undefined;
    return { kind: "folder", name, url: "", fileTypes: ["pdf"], folder, classification: "generic", notes };
  }
  const url = typeof input.url === "string" ? input.url.trim() : "";
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new Error("Enter the full address of the start page, starting with https://."); }
  if (!/^https?:$/.test(parsed.protocol)) throw new Error("The start page must be an http or https address.");
  const followPattern = typeof input.followPattern === "string" && input.followPattern.trim() ? input.followPattern.trim() : undefined;
  if (followPattern) try { new RegExp(followPattern); } catch { throw new Error("The follow pattern is not a valid regular expression."); }
  const render = input.render === "browser" ? "browser" as const : undefined;
  const revealClick = render && typeof input.revealClick === "string" && input.revealClick.trim() ? input.revealClick.trim() : undefined;
  const downloadPattern = typeof input.downloadPattern === "string" && input.downloadPattern.trim() ? input.downloadPattern.trim() : undefined;
  for (const [pattern, label] of [[revealClick, "button text"], [downloadPattern, "download pattern"]] as const)
    if (pattern) try { new RegExp(pattern); } catch { throw new Error(`The ${label} is not a valid regular expression.`); }
  const fileTypes = Array.isArray(input.fileTypes) ? [...new Set(input.fileTypes.map(String).map(type => type.toLowerCase().replace(/^\./, "")))] : [];
  if (!fileTypes.length || fileTypes.some(type => !/^[a-z0-9]{1,5}$/.test(type))) throw new Error("Choose at least one file type.");
  const folder = typeof input.folder === "string" ? input.folder.trim().replace(/^\/+|\/+$/g, "") : "";
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(folder)) throw new Error("The folder must be one folder name under sources/, such as ikmc.");
  const classification: SourceSiteClassification = input.classification === "kangaroo" ? "kangaroo" : "generic";
  // The V3 archive import reads Kangaroo papers from sources/ikmc only.
  if (classification === "kangaroo" && folder !== kangarooArchiveFolder) throw new Error(`Kangaroo sites are stored in sources/${kangarooArchiveFolder}.`);
  const notes = typeof input.notes === "string" && input.notes.trim() ? input.notes.trim() : undefined;
  const delay = input.downloadDelaySeconds === undefined || input.downloadDelaySeconds === null || input.downloadDelaySeconds === "" ? undefined : Number(input.downloadDelaySeconds);
  if (delay !== undefined && !(delay >= 0 && delay <= 300)) throw new Error("The wait between downloads must be 0 to 300 seconds.");
  const downloadDelaySeconds = delay;
  return { name, url: parsed.href, followPattern, render, revealClick, downloadPattern, ...(downloadDelaySeconds !== undefined ? { downloadDelaySeconds } : {}), fileTypes, folder, classification, notes };
}

/* ---------- Download and conversion status ---------- */

/**
 * found: the last scan listed it and it is not downloaded yet.
 * converted: a V3 quiz holds this file. converting / failed: the latest archive import task for it.
 * ready: Convert would create `target`. covered: V3 already has a quiz for this paper's level and year.
 * not-convertible: not a Kangaroo question paper in PDF (answer keys, other documents, DOCX, generic sites).
 */
export type SourceFileStatus = "found" | "converted" | "converting" | "failed" | "ready" | "covered" | "not-convertible";

export interface SourceSiteFile {
  /** Downloaded files: the path relative to sources/, as the archive import takes it. Found files: the URL. */
  key: string;
  /** Relative to sources/; "" until downloaded. */
  path: string;
  name: string;
  url: string;
  label?: string;
  year?: number;
  level?: string;
  contest?: string;
  /** 0 until downloaded. */
  bytes: number;
  extension: string;
  downloadedAt?: string;
  status: SourceFileStatus;
  target?: { topicId: string; quizId: string; title: string };
  /** The converted quiz's (or the import job's) route. */
  route?: string;
  /** V3 quizzes made from this file or already covering its level and year, each with its Tools route. */
  quizzes?: SourceSiteQuizLink[];
  reason?: string;
}

export interface SourceSiteQuizLink { topicId: string; quizId: string; title: string; route: string }

export interface SourceSiteOverview { site: SourceSite; found: number; files: number; converted: number; ready: number }
/** What a queued, running or paused job is doing for a site. Conversions show on the files ("converting"). */
export type SourceSiteActivity = "scanning" | "downloading";
/** `activity`: per site id, the scan or download a job is doing for it now. */
export interface SourceSiteList { sites: SourceSiteOverview[]; activity: Record<string, SourceSiteActivity> }
export interface SourceSiteDetail { site: SourceSite; files: SourceSiteFile[]; activity?: SourceSiteActivity }

/** A local folder source: no address, scan or download. */
export const isFolderSite = (site: Pick<SourceSite, "kind">) => site.kind === "folder";

/**
 * The index entry of a PDF found in a local folder source, from its path under the folder: the year is a
 * "2019" folder or a year in the name, the level the name without the year and a trailing copy number
 * ("paper-a-1.pdf" → "paper-a"), and the title the file name.
 */
export function folderFileEntry(file: string, indexSite: string): Omit<SourceArchiveIndexEntry, "bytes" | "sha256"> {
  const parts = file.split("/");
  const name = parts[parts.length - 1].replace(/\.pdf$/i, "");
  const yearFolder = parts.slice(0, -1).map(Number).find(value => Number.isInteger(value) && value >= 1990 && value <= 2100);
  const year = yearFolder ?? (Number(/(?:^|\D)((?:19|20)\d\d)(?:\D|$)/.exec(name)?.[1]) || undefined);
  const level = slugify(name.replace(/(?:^|[-_\s])(?:19|20)\d\d(?=$|[-_\s])/g, " ").replace(/[-_\s]+\d{1,2}$/, "")) || undefined;
  return { ...(year ? { year } : {}), ...(level ? { level } : {}), site: indexSite, url: "", file, label: name, title: name.replace(/[-_]+/g, " ").trim() };
}
