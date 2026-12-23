import { useState } from "react";
import { ExternalLink, FileInput, FileText, Link2, Table2 } from "lucide-react";
import * as ui from "../../../../shared/ui";
import type { PlacedQuiz } from "../../domain/contest-coverage";
import { onSitePage, type CatalogFile, type SourceCandidateFile } from "../../domain/contest-source-candidates";
import { fileItemKey, quizItemKey, type MatrixCell, type MatrixPaper } from "../../domain/contest-matrix";
import { sourceSiteRoute } from "../../../source-sites/domain/source-site-routes";
import { SourcePdfPreview } from "../../../source-sites/components/SourcePdfPreview";
import { errorText, fill, type CoverageCopy } from "../quiz-manager/contest-coverage-copy";
import type { StructureCopy } from "./StructureSourcesDialog";
import type en from "../../../../shared/localization/en.json";
import { QuizQuestionsPreview } from "./QuizQuestionsPreview";

/** Something of a cell to show or compare: a converted quiz, or one copy of a source paper, with its paper. */
export type CellItem = { key: string; label: string; paper?: MatrixPaper } & ({ kind: "file"; file: CatalogFile } | { kind: "quiz"; quiz: PlacedQuiz });
export type ItemView = "quiz" | "pdf";
type MatrixCopy = StructureCopy["matrix"];

/** A copy's key on its source site page. */
const fileKey = (file: SourceCandidateFile) => `${file.path ?? file.url}${file.pages ? `#${file.pages[0]}-${file.pages[1]}` : ""}`;
export const fileName = (file: CatalogFile) => (file.path ?? file.url).split("/").pop() ?? file.url;

const paperName = (paper: MatrixPaper, copy: MatrixCopy) =>
  paper.name ? paper.name.replace(/#(\d+)/, (_, n: string) => fill(copy.exam, { number: n })) : copy.thePaper;
const quizItem = (quiz: PlacedQuiz, copy: MatrixCopy, paper?: MatrixPaper): CellItem => ({ key: quizItemKey(quiz), kind: "quiz", quiz, paper,
  label: [paper && paperName(paper, copy), fill(copy.quizItem, { title: quiz.title })].filter(Boolean).join(" · ") });
const fileItem = (file: CatalogFile, copy: MatrixCopy, paper?: MatrixPaper): CellItem => ({ key: fileItemKey(file), kind: "file", file, paper,
  label: [paper && paperName(paper, copy), file.siteName, fileName(file), file.pages && `${file.pages[0]}–${file.pages[1]}`,
    ...(paper?.twins[fileItemKey(file)] ?? []).map(twin => twin.siteName)].filter(Boolean).join(" · ") });

/**
 * What a cell can show: a converted paper's quizzes (its source copies are details of the quiz, unless `sources`), an
 * unconverted paper's copies, then the slot's quizzes no paper matches; with `marked`, the ones marked duplicates too.
 */
export function cellItems(cell: MatrixCell, copy: MatrixCopy, { sources = false, marked = false } = {}): CellItem[] {
  const matched = new Set(cell.papers.flatMap(paper => paper.quizzes));
  // A converted paper's copies are its quiz's sources, except one still to decide on: it has a badge of its own.
  const open = new Set((cell.undecided ?? []).flat());
  return [
    ...cell.papers.flatMap(paper => [
      ...paper.quizzes.map(quiz => quizItem(quiz, copy, paper)),
      ...paper.copies.filter((file, index) => !paper.quizzes.length || sources || (index > 0 && open.has(fileItemKey(file))))
        .map(file => fileItem(file, copy, paper)),
    ]),
    ...[...cell.quizzes.filter(quiz => !matched.has(quiz)), ...cell.extras].map(quiz => quizItem(quiz, copy)),
    ...marked ? cell.marked.map(entry => entry.quiz ? quizItem(entry.quiz, copy) : fileItem(entry.file!, copy)) : [],
  ];
}

/**
 * Where an item comes from: a copy is its own source; a quiz's matched paper gives its site and link. A converted
 * quiz's PDF is its own source.pdf (its manifest), the same file its quiz page shows, not a copy of the paper.
 */
export function itemSource(item: CellItem | undefined) {
  const source = item?.kind === "file" ? item.file : item?.paper?.copies[0];
  const quizPdf = item?.kind === "quiz" && item.quiz.hasSourcePdf ? item.quiz.manifestPath : undefined;
  return { source, quizPdf };
}

/** What an item can do: convert a copy (a button: it acts on the paper), and one "Open" menu for the rest. */
export function useCellItemActions({ cell, folder, topicId, copy, coverage, onNavigate, onConverting }: {
  cell: MatrixCell; folder: string; topicId?: string; copy: StructureCopy; coverage: CoverageCopy;
  onNavigate(route: string): void; onConverting(jobIds: string[]): void;
}) {
  const text = copy.matrix;
  const toast = ui.useToast();
  const [converting, setConverting] = useState(false);
  const convert = async (file: CatalogFile) => {
    setConverting(true);
    try {
      const placed = await window.getgo.placeContestSourceFile(folder, file.path!, { level: topicId!, year: cell.year, round: cell.round }, file.pages);
      const before = new Set((await window.getgo.getBackgroundJobs()).jobs.map(job => job.id));
      const after = await window.getgo.startArchiveV3Import({ includeFiles: [placed], aiProvider: "auto", dynamic: false });
      onConverting(after.jobs.map(job => job.id).filter(id => !before.has(id)));
      toast.show({ title: coverage.convertStarted, description: coverage.convertStartedDescription, job: true });
    } catch (cause) { toast.show({ title: coverage.convertFailed, description: errorText(cause), variant: "error" }); }
    finally { setConverting(false); }
  };
  const convertButton = (file: CatalogFile, paper?: MatrixPaper) => !paper?.quizzes.length && topicId && file.path
    && <ui.Button variant="icon" icon={<FileInput />} disabled={converting}
      aria-label={coverage.convert} title={fill(coverage.convertHelp, { folder: folder.toLowerCase() })} onClick={() => void convert(file)} />;
  const openMenu = (file?: CatalogFile, paper?: MatrixPaper, quizRoute?: string, quizPdf?: string) => {
    // A backup's file has no site page: an identical copy on a source site opens instead, else no item.
    const site = file && onSitePage(file, paper?.twins[fileItemKey(file)]);
    const items: ui.ActionMenuItem[] = [
      ...(quizRoute ? [{ id: "quiz", label: coverage.openQuiz, icon: ExternalLink, onSelect: () => onNavigate(quizRoute) }] : []),
      ...(site ? [{ id: "site", label: text.openInSite, description: site.siteName, icon: Table2,
        onSelect: () => onNavigate(sourceSiteRoute(site.siteId, site.path ? fileKey(site) : site.url)) }] : []),
      ...(file?.url ? [{ id: "link", label: coverage.openLink, icon: Link2, onSelect: () => void window.getgo.openSourceSiteUrl(file.url).catch(() => undefined) }] : []),
      ...(quizPdf || file?.path ? [{ id: "pdf", label: text.openPdfApp, icon: FileText,
        onSelect: () => void (quizPdf ? window.getgo.openQuizSourcePdf(quizPdf) : window.getgo.openSourcePdf(file!.path!)).catch(cause => toast.show({ title: text.openPdfApp, description: errorText(cause), variant: "error" })) }] : []),
    ];
    return items.length > 0 && <ui.ActionMenu label={text.openMenu} items={items} variant="outline" />;
  };
  /** Convert (when it applies), the "Open" menu, and a converted quiz's switch to its source PDF. */
  const itemActions = (item: CellItem, view: ItemView, onView: (view: ItemView) => void) => {
    const { source, quizPdf: pdf } = itemSource(item);
    const showPdf = Boolean(pdf) && view === "pdf";
    return <>
      {source && item.kind === "file" && convertButton(source, item.paper)}
      {openMenu(source, item.paper, item.kind === "quiz" ? item.quiz.route : undefined, pdf)}
      {/* A converted quiz's PDF icon shows its source PDF here (pressed while shown); again, back to the quiz. */}
      {pdf && <ui.Button variant="icon" icon={<FileText />} className={showPdf ? "is-pressed" : undefined} aria-pressed={showPdf}
        aria-label={showPdf ? text.viewQuiz : text.viewPdf} title={showPdf ? text.viewQuiz : text.viewPdf} onClick={() => onView(showPdf ? "quiz" : "pdf")} />}
    </>;
  };
  return { itemActions };
}

/** An item as the panel shows it: a copy's PDF at its pages, or a quiz's questions (or, switched, its source PDF). */
export function CellItemPreview({ item, view, copy, sourceCopy }: { item: CellItem; view: ItemView; copy: MatrixCopy; sourceCopy: typeof en.sourceSites }) {
  if (item.kind === "file") return <SourcePdfPreview pdf={item.file.path?.toLowerCase().endsWith(".pdf") ? item.file.path : ""} page={item.file.pages?.[0]}
    title={fileName(item.file)} missing={item.file.path ? sourceCopy.previewNotPdf : sourceCopy.previewNotDownloaded} copy={sourceCopy} />;
  // No source PDF: its questions, whatever view was carried over from another badge or column.
  if (item.quiz.manifestPath && item.quiz.hasSourcePdf && view === "pdf") return <SourcePdfPreview pdf="" quiz={item.quiz.manifestPath} title={item.quiz.title} missing={sourceCopy.previewNotPdf} copy={sourceCopy} />;
  return item.quiz.manifestPath ? <QuizQuestionsPreview manifestPath={item.quiz.manifestPath} loading={copy.quizLoading} failed={copy.quizFailed} empty={copy.quizEmpty} />
    : <ui.EmptyState scope="section" title={copy.quizFailed} />;
}

/** The heading an item shows: the quiz's title, or the PDF's name with its pages. */
export const itemHeading = (item: CellItem, coverage: CoverageCopy) => item.kind === "quiz" ? item.quiz.title
  : [fileName(item.file), item.file.pages && fill(coverage.pages, { from: item.file.pages[0], to: item.file.pages[1] })].filter(Boolean).join(" · ");

/** An item's tooltip: where it sits and its source. */
export const itemTooltip = (item: CellItem | undefined, slot: string) => {
  const { source } = itemSource(item);
  return [slot, source && `${source.siteName} · ${source.path ? `sources/${source.path}` : source.url}`].filter(Boolean).join("\n");
};
