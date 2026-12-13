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

export function extractLinks(html: string, baseUrl: string): HtmlLink[] {
  const links: HtmlLink[] = [];
  for (const match of html.matchAll(/<a\b[^>]*?href\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi)) {
    const rawHref = match[2].replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_all, name: string) => entities[name]);
    let href: string;
    try { href = new URL(rawHref.trim(), baseUrl).toString(); } catch { continue; }
    const text = match[3].replace(/<[^>]+>/g, " ").replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_all, name: string) => entities[name])
      .replace(/\s+/g, " ").trim();
    links.push({ href, text });
  }
  return links;
}

export function levelFromTopicId(topicId: string): KangarooLevel | null {
  const match = /^ikmc-main-(.+)$/.exec(topicId);
  return match && (kangarooLevels as readonly string[]).includes(match[1]) ? match[1] as KangarooLevel : null;
}

/** Reads a level from a label such as "Class 7-8_IKMC 2005", "CLASS 11, 12 & 13", "2025_Kadett.pdf" or "Pre-Ecolier". */
export function levelFromLabel(value: string): KangarooLevel | null {
  const text = decodeURIComponent(value).toLowerCase();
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
  const years = [...decodeURIComponent(value).matchAll(/(?<!\d)(20[0-4]\d|199\d)(?!\d)/g)].map((match) => Number(match[1]));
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
    ? `other-${site}-${(decodeURIComponent(new URL(paper.url).pathname.split("/").pop() ?? "file.pdf")).replace(/[^A-Za-z0-9._-]+/g, "_")}`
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
  return data.byteLength > 10_000 && Buffer.from(data.subarray(0, 5)).toString("latin1") === "%PDF-";
}
