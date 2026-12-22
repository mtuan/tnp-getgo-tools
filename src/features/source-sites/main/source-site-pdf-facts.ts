import { detectRound } from "../../topics/domain/contest-coverage.js";
import { manualFactsFor, manualFactsParts, sourceFileFacts, type ManualFileFacts, type SourceCandidateFile, type SourceFileKind } from "../../topics/domain/contest-source-candidates.js";
import { pdfOutline, type PdfContents } from "../../topics/domain/source-pdf-exams.js";
import { cachedPdfContents } from "../../topics/repository/source-pdf-contents-cache.js";
import { readManualFileFacts } from "./source-file-facts-repository.js";
import type { SourceSite, SourceSiteFile, SourceSiteFileKind } from "../domain/source-sites.js";

const kinds: Record<SourceFileKind, SourceSiteFileKind> = { paper: "quiz", compilation: "quizzes", answers: "answers", practice: "practice", other: "other" };

/**
 * A site's files with what the Contests catalog reads from them: the contest, year, level, round and region from
 * the index, the name and, once the PDF was read, its title and each exam's heading. A PDF that holds several
 * exams becomes one row per exam, with its pages and heading.
 */
export async function withPdfFacts(root: string, site: Pick<SourceSite, "id" | "name" | "folder">, rows: SourceSiteFile[]): Promise<SourceSiteFile[]> {
  const contents = await cachedPdfContents(root, rows.filter(row => row.path && row.extension === "pdf").map(row => row.path), true);
  const manual = await readManualFileFacts(root);
  return rows.flatMap(row => describe(site, row, row.path ? contents.get(row.path) : undefined, manual));
}

export function describe(site: Pick<SourceSite, "id" | "name" | "folder">, row: SourceSiteFile, read: PdfContents | undefined, manual: Record<string, ManualFileFacts> = {}): SourceSiteFile[] {
  const candidate: SourceCandidateFile = {
    siteId: site.id, siteName: site.name, url: row.url, folder: row.path ? row.path.split("/")[0] : site.folder,
    ...(row.path ? { path: row.path } : {}), ...(row.label ? { label: row.label } : {}), ...(row.year ? { year: row.year } : {}),
    ...(row.level ? { level: row.level } : {}), ...(row.contest ? { contest: row.contest } : {}),
  };
  const outline = read && pdfOutline(read);
  const base = { ...candidate, ...(outline?.title ? { documentTitle: outline.title } : {}), ...(read?.partial ? { partlyRead: true } : {}) };
  const pdfRead = read ? { pdfRead: read.partial ? "partial" as const : "whole" as const } : {};
  const withFacts = (described: SourceCandidateFile, extra: Partial<SourceSiteFile>): SourceSiteFile => {
    const where = { ...(row.path ? { path: row.path } : {}), url: row.url, ...(described.pages ? { pages: described.pages } : {}) };
    const set = manualFactsFor(manual, where);
    const parts = described.pages ? manualFactsParts(manual, where) : undefined;
    const file = set ? { ...described, manual: set } : described;
    const facts = sourceFileFacts(file);
    // Facts cleared by hand are dropped from the row too, not only left unset.
    const cleared = Object.fromEntries((["contest", "year", "level", "round", "region"] as const)
      .filter(fact => set?.[fact] === "" || set?.[fact] === 0).map(fact => [fact, undefined]));
    return {
      ...row, ...pdfRead, ...extra, ...(set ? { manual: set } : {}), ...(parts && (parts.whole || parts.exam) ? { manualParts: parts } : {}), ...(set?.type ? { customType: set.type } : {}),
      kind: row.extension && row.extension !== "pdf" && !set?.kind ? "other" : kinds[facts.kind],
      ...(facts.contest ? { contest: facts.contest } : {}), ...(facts.year ? { year: facts.year } : {}), ...(facts.level && (set?.level || (row.level !== "answers" && row.level !== "other")) ? { level: facts.level } : {}),
      ...(facts.round ? { round: facts.round } : {}), ...(facts.region ? { region: facts.region } : {}), ...cleared,
    };
  };
  const exams = outline && !read?.partial ? outline.exams : [];
  if (exams.length < 2) return [withFacts(base, {})];
  // A compilation names the round once per section ("ĐỀ SỐ 1: Đề thi Vòng loại…", then "ĐỀ SỐ 2", "ĐỀ SỐ 3"), so a
  // quiz whose heading names neither a round nor a year is in the round of the quiz before it. A heading with a year
  // and no round ("2019 National Examinations") is a paper of the main round.
  let sectionRound: string | undefined;
  return exams.map(exam => {
    const file = withFacts({ ...base, pages: exam.pages, heading: exam.heading },
      { key: `${row.key}#${exam.pages[0]}-${exam.pages[1]}`, pages: exam.pages, heading: exam.heading });
    const named = detectRound(exam.heading);
    sectionRound = named ?? sectionRound;
    return !named && sectionRound && !/(?<!\d)(?:19|20)\d\d(?!\d)/.test(exam.heading) && file.manual?.round === undefined ? { ...file, round: sectionRound } : file;
  });
}
