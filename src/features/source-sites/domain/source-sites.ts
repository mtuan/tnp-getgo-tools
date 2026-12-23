import { contestFromText } from "./source-file-facts.js";
import type { ManualFactsParts, ManualFileFacts } from "../../topics/domain/contest-source-candidates.js";
import type { SourceFileVocabulary } from "./source-file-vocabulary.js";
import { extractLinks, levelFromLabel, safeDecode, viewedFile, yearFromLabel, type HtmlLink, type SourcePaperKind } from "../../source-pdf-sync/domain/source-pdf-sync.js";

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
  /**
   * A regular expression; links on the start page whose URL matches are opened one level down and scanned too.
   * Without one, a start page that lists no files has its same-site links opened instead.
   */
  followPattern?: string;
  /**
   * "browser" opens the start page in a hidden browser window, for pages that build their links with JavaScript.
   * "html" only reads the HTML. Absent: the HTML first, then the browser when the HTML lists no files.
   */
  render?: "html" | "browser";
  /** Browser pages only: a regular expression for the text of buttons to click before reading links, e.g. "^All years". */
  revealClick?: string;
  /** A regular expression; links whose URL matches are downloaded even without a file extension (the server names the file). */
  downloadPattern?: string;
  /** File extensions to download, lowercase, without the dot. */
  fileTypes: string[];
  /** Clicks from the start page a scan follows the site's own links. Default `defaultCrawlDepth`. */
  crawlDepth?: number;
  /** Seconds to wait between two downloads from this site, for sites that refuse fast requests. Default 1.5. */
  downloadDelaySeconds?: number;
  /** Archive folder relative to sources/, e.g. "ikmc". Its index.json lists every stored file. */
  folder: string;
  /** Absent until the first scan decides it: "kangaroo" when the files look like Kangaroo papers, else "generic". */
  classification?: SourceSiteClassification;
  /** The `site` value written in index.json entries; defaults to the id. */
  indexSite: string;
  notes?: string;
  lastScan?: SourceSiteScanSummary;
  /** When the site was added or last edited (absent for sites saved before this was recorded). */
  editedAt?: string;
}

export type SourceSiteInput = Pick<SourceSite, "kind" | "name" | "url" | "followPattern" | "render" | "revealClick" | "downloadPattern" | "downloadDelaySeconds" | "crawlDepth" | "fileTypes" | "folder" | "classification" | "notes">;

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
  /** The contest's round, for a paper put in the contest's archive for a round other than the main one ("Final"). */
  round?: string;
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

/** Words that mark a Kangaroo site or paper, in the languages of the sites Tools reads. */
const kangarooWords = /kangaroo|kangourou|k(?:ä|ae|a)nguru|canguro|kengur|ikmc/i;

/**
 * Whether a site whose classification is not chosen yet lists Kangaroo papers: Kangaroo is named in its address,
 * name or file labels, and at least a third of its files name a Kangaroo level.
 */
export function looksLikeKangaroo(files: Array<Pick<FoundSourceFile, "url" | "label">>, site: Pick<SourceSite, "url" | "name">): boolean {
  if (!files.length || !kangarooWords.test([site.url, site.name, ...files.map(file => `${file.label} ${file.url}`)].join(" "))) return false;
  const levelled = files.filter(file => levelFromLabel(file.label) ?? levelFromLabel(new URL(file.url).pathname.split("/").pop() ?? "")).length;
  return levelled * 3 >= files.length;
}

/** The name and archive folder of a site added with only its address: "codemath.vn" and "codemath-vn". */
export function siteDefaultsFromUrl(url: string): { name: string; folder: string } {
  const host = new URL(url).hostname.replace(/^www\./i, "");
  return { name: host, folder: slugify(host) || "site" };
}

/**
 * How many "?…" variations of one address in a row (combined filters, sorting, calendars) may lead to no new file or
 * page before a scan opens no more of them. Only variations with two or more settings count: one is often a page's id.
 * Each set of settings is counted on its own ("grade & contest" apart from "grade & price"), as one may list files another does not. A scan has no page limit, so this and the crawl depth are what end it.
 */
export const maxFruitlessVariations = 200;
/** Clicks from the start page a scan follows a site's own links when the site does not set its own depth. */
export const defaultCrawlDepth = 4;
export const maxCrawlDepth = 10;

const trackingParameters = /^(utm_[a-z]+|fbclid|gclid|ref|share)$/i;
/** Parameters that only say which page to go back to; they make a copy of one page for every page that links to it. */
const returnParameters = /^(return|return_?(url|to)|next|redirect|redirect_?(url|to))$/i;
/** A page's address without its #anchor, tracking and "return to" parameters, so one page is read only once per scan. */
export function normalizePageUrl(href: string): string {
  const url = new URL(href);
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) if (trackingParameters.test(key) || (returnParameters.test(key) && /^(\/|https?:)/i.test(url.searchParams.get(key) ?? ""))) url.searchParams.delete(key);
  return url.href;
}

/** Words in a link's text or address that suggest it leads to papers; such pages are opened first. */
const paperWords = /đề|de-?thi|exam|paper|past|test|olymp|contest|competition|kangaroo|ikmc|math|toan|toán|tin-?tuc|news|download|tai-?lieu|tài liệu|giai|giải/i;

/**
 * Same-site pages a page links to, opened when the start page itself lists no files and the site has no follow
 * pattern. Links below the start page's folder come first, then links whose text or address suggests papers;
 * files, anchors, account pages and the start page are skipped.
 */
export function sameSitePages(links: Array<{ href: string; text: string }>, pageUrl: string): Array<{ url: string; year?: number }> {
  const start = new URL(normalizePageUrl(pageUrl));
  const folder = start.pathname.replace(/[^/]*$/, "");
  const pages = new Map<string, number | undefined>();
  for (const link of links) {
    let url: URL;
    try { url = new URL(normalizePageUrl(link.href)); } catch { continue; }
    if (!/^https?:$/.test(url.protocol) || url.host !== start.host || url.href === start.href) continue;
    const extension = fileExtension(url.href);
    if (extension && !/^(html?|php|aspx?|jsp)$/.test(extension)) continue;
    if (/\/(login|logout|sign-?in|sign-?up|register|cart|checkout|account|wp-admin|feed)\b/i.test(url.pathname)) continue;
    // Vietnamese sign-in and sign-up pages (one per page that links to them, through ?return=), and links that only
    // download a file already listed from the page: neither may use up the pages a scan opens.
    if (/\/(dang-nhap|dang-xuat|dang-ky|dang-ky-nhan-tu-van|quen-mat-khau)(\.html?)?\/?$/i.test(url.pathname) || viewedFile(url.href)) continue;
    if (!pages.has(url.href)) pages.set(url.href, yearFromLabel(link.text) ?? undefined);
  }
  const texts = new Map<string, string>();
  for (const link of links) try { texts.set(normalizePageUrl(link.href), link.text); } catch { /* not an address */ }
  const rank = (url: string) => (new URL(url).pathname.startsWith(folder) ? 0 : 2) + (paperWords.test(`${safeDecode(url)} ${texts.get(url) ?? ""}`) ? 0 : 1);
  return [...pages].map(([url, year]) => ({ url, year })).sort((a, b) => rank(a.url) - rank(b.url));
}

/** A link read from a page rendered in a browser, with the text of the card and the section around it. */
export interface RenderedLink { href: string; text: string; context: string; section: string }

export const slugify = (value: string) => value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

export function fileExtension(url: string): string {
  try {
    const name = safeDecode(new URL(url).pathname.split("/").pop() ?? "");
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

/**
 * The id of a Google Drive file a link points to ("drive.google.com/file/d/<id>/view", ".../preview", "open?id=<id>",
 * "uc?id=<id>"), or undefined. Many sites share their papers this way instead of uploading them; folders are not files.
 */
export function googleDriveFileId(href: string): string | undefined {
  let url: URL;
  try { url = new URL(href); } catch { return undefined; }
  if (!/^(drive|docs)\.google\.com$|^drive\.usercontent\.google\.com$/i.test(url.hostname)) return undefined;
  const id = /^\/file\/d\/([-\w]{10,})(?:\/|$)/.exec(url.pathname)?.[1]
    ?? (/^\/(open|uc|download)\/?$/.test(url.pathname) ? url.searchParams.get("id") ?? undefined : undefined);
  return id && /^[-\w]{10,}$/.test(id) ? id : undefined;
}

/** Where a Google Drive file is downloaded from; the server names the file. */
export const googleDriveDownloadUrl = (id: string) => `https://drive.google.com/uc?export=download&id=${id}`;

/**
 * A link to a file to download: its download address, its extension ("" when the server names the file) and its
 * file name, or null when the link is no file. A Google Drive file is listed under its download address.
 */
function fileLink(href: string, site: ScanRule): { url: string; extension: string; fileName: string; driveId?: string } | null {
  const driveId = googleDriveFileId(href);
  if (driveId) return { url: googleDriveDownloadUrl(driveId), extension: "", fileName: "", driveId };
  const extension = downloadExtension(href, site);
  if (extension === null) return null;
  return { url: href, extension, fileName: safeDecode(new URL(href).pathname.split("/").pop() ?? "") };
}

/**
 * Link text that says nothing about the file ("Download", "Tải về (mở tab mới)", "PDF", "Tại đây", "Click vào đây");
 * the file name is used instead.
 */
const genericLinkText = /^\s*\(?\s*(?:download|t[ảa]i(?:\s*v[ềe])?|t[ảa]i xu[ốo]ng|xem|view|open|pdf|here|click here|link|(?:xem\s+)?t[ạa]i\s+đ[âa]y|click(?:\s+v[àa]o)?\s+đ[âa]y|view here)?\s*\)?\s*(?:\([^)]*\))?\s*$/i;

/** A file's label: the link text unless it says nothing (or is the address itself), else its file name. */
const fileLabel = (text: string, fileName: string, driveId?: string) =>
  (!genericLinkText.test(text) && !/^https?:\/\//i.test(text.trim()) ? text : "") || fileName || (driveId ? `Google Drive file ${driveId}` : text);

/** A page's links: its HTML, or the links already read from it (a saved page). */
const pageLinks = (page: string | HtmlLink[], pageUrl: string) => typeof page === "string" ? extractLinks(page, pageUrl) : page;

export function findSiteFiles(page: string | HtmlLink[], pageUrl: string, site: ScanRule, defaultYear?: number): FoundSourceFile[] {
  const found: FoundSourceFile[] = [];
  for (const link of pageLinks(page, pageUrl)) {
    const file = fileLink(link.href, site);
    if (!file) continue;
    const { extension, fileName } = file;
    const year = yearFromLabel(link.text) ?? defaultYear ?? yearFromLabel(fileName) ?? undefined;
    const level: SourcePaperKind | undefined = site.classification === "kangaroo"
      ? levelFromLabel(link.text) ?? levelFromLabel(fileName) ?? (/answer|solution|key/i.test(`${link.text} ${fileName}`) ? "answers" : "other")
      : undefined;
    found.push({ url: file.url, label: fileLabel(link.text, fileName, file.driveId), extension, year, level });
  }
  return [...new Map(found.map(file => [file.url, file])).values()];
}

const answerPattern = /answer|solution|\bkey\b/i;

/**
 * Files among the links of a browser-rendered page. A link labelled only "Paper" or "Answer Key" takes its
 * year, level and contest from its card (`context`) and the section around it.
 */
export function findRenderedSiteFiles(links: RenderedLink[], site: ScanRule): FoundSourceFile[] {
  const found = new Map<string, FoundSourceFile>();
  for (const link of links) {
    let file: ReturnType<typeof fileLink>;
    try { file = fileLink(link.href, site); } catch { continue; }
    if (!file || found.has(file.url)) continue;
    const { extension, fileName } = file;
    const year = yearFromLabel(link.text) ?? yearFromLabel(link.context) ?? yearFromLabel(link.section) ?? undefined;
    const contest = contestFromText(link.context) ?? contestFromText(link.text);
    const answers = answerPattern.test(link.text);
    const cardLevel = site.classification === "kangaroo" ? levelFromLabel(link.context.replace(/answer|solution|\bkey\b/gi, " ")) ?? undefined : undefined;
    const level: SourcePaperKind | undefined = site.classification !== "kangaroo" ? undefined
      : answers ? "answers" : levelFromLabel(link.text) ?? cardLevel ?? levelFromLabel(fileName) ?? "other";
    const card = link.context.replace(/\s+/g, " ").trim().slice(0, 80);
    found.set(file.url, {
      url: file.url, label: [card || link.text, link.text && card.includes(link.text) ? "" : link.text].filter(Boolean).join(" · ") || fileLabel(link.text, fileName, file.driveId),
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
export function followLinks(page: string | HtmlLink[], pageUrl: string, pattern: string | undefined): Array<{ url: string; year?: number }> {
  if (!pattern) return [];
  const matcher = new RegExp(pattern, "i");
  const start = new URL(pageUrl);
  const pages = new Map<string, number | undefined>();
  for (const link of pageLinks(page, pageUrl)) {
    const url = new URL(link.href);
    url.hash = "";
    if (url.host !== start.host || !matcher.test(url.pathname + url.search) || fileExtension(url.href)) continue;
    if (!pages.has(url.href)) pages.set(url.href, yearFromLabel(link.text) ?? undefined);
  }
  return [...pages].map(([url, year]) => ({ url, year }));
}

/** A file name kept to ASCII: Vietnamese and other accents are dropped ("Đề thi" → "De_thi"), anything else becomes "_". */
const safeName = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "") || "file";

/** Where a found file is stored, relative to sources/<folder>. */
export function archiveFileName(file: FoundSourceFile, site: Pick<SourceSite, "classification" | "indexSite">, downloadName?: string): string {
  const driveId = googleDriveFileId(file.url);
  const original = safeName(downloadName ?? (driveId ? `drive-${driveId}${file.extension ? `.${file.extension}` : ""}` : safeDecode(new URL(file.url).pathname.split("/").pop() ?? `file.${file.extension}`)));
  const year = file.year ? String(file.year) : "undated";
  if (site.classification !== "kangaroo" || !file.level || file.level === "other") return `${year}/other-${site.indexSite}-${original}`;
  const kind = file.level === "answers" && file.answersFor ? `${file.answersFor}-answers` : file.level;
  return `${year}/${kind}-${site.indexSite}.${file.extension}`;
}

/** Validates a site from the editor; the id is derived from the name on create. */
export function parseSourceSiteInput(value: unknown): SourceSiteInput {
  const input = (value ?? {}) as Record<string, unknown>;
  let name = typeof input.name === "string" ? input.name.trim() : "";
  if (input.kind === "folder") {
    if (!name) throw new Error("Enter a name for the site.");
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
  // A site added with only its address takes its name and folder from the address.
  const defaults = siteDefaultsFromUrl(parsed.href);
  name ||= defaults.name;
  const followPattern = typeof input.followPattern === "string" && input.followPattern.trim() ? input.followPattern.trim() : undefined;
  if (followPattern) try { new RegExp(followPattern); } catch { throw new Error("The follow pattern is not a valid regular expression."); }
  const render = input.render === "browser" ? "browser" as const : undefined;
  const revealClick = render && typeof input.revealClick === "string" && input.revealClick.trim() ? input.revealClick.trim() : undefined;
  const downloadPattern = typeof input.downloadPattern === "string" && input.downloadPattern.trim() ? input.downloadPattern.trim() : undefined;
  for (const [pattern, label] of [[revealClick, "button text"], [downloadPattern, "download pattern"]] as const)
    if (pattern) try { new RegExp(pattern); } catch { throw new Error(`The ${label} is not a valid regular expression.`); }
  const fileTypes = Array.isArray(input.fileTypes) ? [...new Set(input.fileTypes.map(String).map(type => type.toLowerCase().replace(/^\./, "")))] : ["pdf"];
  if (!fileTypes.length || fileTypes.some(type => !/^[a-z0-9]{1,5}$/.test(type))) throw new Error("Choose at least one file type.");
  const classification: SourceSiteClassification | undefined = input.classification === "kangaroo" ? "kangaroo" : input.classification === "generic" ? "generic" : undefined;
  const folder = (typeof input.folder === "string" ? input.folder.trim().replace(/^\/+|\/+$/g, "") : "")
    || (classification === "kangaroo" ? kangarooArchiveFolder : defaults.folder);
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(folder)) throw new Error("The folder must be one folder name under sources/, such as ikmc.");
  // The V3 archive import reads Kangaroo papers from sources/ikmc only.
  if (classification === "kangaroo" && folder !== kangarooArchiveFolder) throw new Error(`Kangaroo sites are stored in sources/${kangarooArchiveFolder}.`);
  const notes = typeof input.notes === "string" && input.notes.trim() ? input.notes.trim() : undefined;
  const delay = input.downloadDelaySeconds === undefined || input.downloadDelaySeconds === null || input.downloadDelaySeconds === "" ? undefined : Number(input.downloadDelaySeconds);
  if (delay !== undefined && !(delay >= 0 && delay <= 300)) throw new Error("The wait between downloads must be 0 to 300 seconds.");
  const downloadDelaySeconds = delay;
  const depth = input.crawlDepth === undefined || input.crawlDepth === null || input.crawlDepth === "" ? undefined : Number(input.crawlDepth);
  if (depth !== undefined && !(Number.isInteger(depth) && depth >= 1 && depth <= maxCrawlDepth)) throw new Error(`The number of clicks must be a whole number from 1 to ${maxCrawlDepth}.`);
  return { name, url: parsed.href, followPattern, render, revealClick, downloadPattern, ...(downloadDelaySeconds !== undefined ? { downloadDelaySeconds } : {}), ...(depth !== undefined ? { crawlDepth: depth } : {}), fileTypes, folder, classification, notes };
}

/* ---------- Download and conversion status ---------- */

/**
 * found: the last scan listed it and it is not downloaded yet.
 * converted: a V3 quiz holds this file. converting / failed: the latest archive import task for it.
 * ready: Convert would create `target`. covered: V3 already has a quiz for this paper's level and year.
 * not-convertible: not a Kangaroo question paper in PDF (answer keys, other documents, DOCX, generic sites).
 */
export type SourceFileStatus = "found" | "dead-link" | "converted" | "converting" | "failed" | "ready" | "covered" | "not-convertible";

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
  /** `folder`: where Convert writes the quiz, relative to the quiz repository (ready and failed files). */
  target?: { topicId: string; quizId: string; title: string; folder?: string };
  /** The converted quiz's (or the import job's) route. */
  route?: string;
  /** V3 quizzes made from this file or already covering its level and year, each with its Tools route. */
  quizzes?: SourceSiteQuizLink[];
  reason?: string;
  /** Read from its name and, once read, the PDF itself: the round ("Pre-NE", "Final"; none for the main round) and region. */
  round?: string;
  region?: string;
  /** One quiz of a PDF that holds several: its first and last page, and its heading. */
  pages?: [number, number];
  heading?: string;
  /** What the file is: a quiz, several quizzes (a compilation not split yet), answers, practice or other. */
  kind?: SourceSiteFileKind;
  /** A type named by hand ("Đề minh họa"); `kind` is then "other". */
  customType?: string;
  /** What someone set by hand (kept in sources/source-file-facts.json); it wins over what was read. */
  manual?: ManualFileFacts;
  /** One quiz of a PDF that holds several: its manual facts set for the whole PDF and for this quiz alone. */
  manualParts?: ManualFactsParts;
  /** Whether the PDF itself was read: in whole, or only its first pages. */
  pdfRead?: "whole" | "partial";
}

export type SourceSiteFileKind = "quiz" | "quizzes" | "answers" | "practice" | "other";

export interface SourceSiteQuizLink { topicId: string; quizId: string; title: string; route: string }

/** `lastActivityAt`: the site's latest scan, download, import of its files, or edit; absent when there was none. */
export interface SourceSiteOverview { site: SourceSite; found: number; files: number; converted: number; ready: number; lastActivityAt?: string }

/** The latest of the given ISO times, or undefined when there are none. */
export const latestTime = (...times: Array<string | undefined>) => times.reduce<string | undefined>((latest, time) => time && (!latest || time > latest) ? time : latest, undefined);

/** The sites list order: the most recent activity first, sites with none last, then by name. */
export const bySiteActivity = (a: SourceSiteOverview, b: SourceSiteOverview) =>
  (b.lastActivityAt ?? "").localeCompare(a.lastActivityAt ?? "") || a.site.name.localeCompare(b.site.name, undefined, { numeric: true });
/** What a queued, running or paused job is doing for a site. Conversions show on the files ("converting"). */
export type SourceSiteActivity = "scanning" | "downloading" | "reading";
/** `activity`: per site id, the scan or download a job is doing for it now. */
export interface SourceSiteList { sites: SourceSiteOverview[]; activity: Record<string, SourceSiteActivity> }
export interface SourceSiteDetail {
  site: SourceSite;
  files: SourceSiteFile[];
  activity?: SourceSiteActivity;
  /** Values added by hand for the files' facts, offered in every site's dropdowns. */
  vocabulary?: SourceFileVocabulary;
}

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
