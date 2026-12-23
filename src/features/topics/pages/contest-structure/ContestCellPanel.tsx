import { useState } from "react";
import { createPortal } from "react-dom";
import { CircleOff, Columns2, ExternalLink, FileInput, FileText, Link2, RotateCcw, Table2, Undo2, X } from "lucide-react";
import * as ui from "../../../../shared/ui";
import type { PlacedQuiz } from "../../domain/contest-coverage";
import { onSitePage, type CatalogFile, type SourceCandidateFile } from "../../domain/contest-source-candidates";
import { pairKey } from "../../domain/contest-coverage";
import { fileItemKey, quizItemKey, type MatrixCell, type MatrixPaper } from "../../domain/contest-matrix";
import { sourceSiteRoute } from "../../../source-sites/domain/source-site-routes";
import { SourcePdfPreview } from "../../../source-sites/components/SourcePdfPreview";
import { errorText, fill, type CoverageCopy } from "../quiz-manager/contest-coverage-copy";
import type { StructureCopy } from "./StructureSourcesDialog";
import type en from "../../../../shared/localization/en.json";
import { QuizQuestionsPreview } from "./QuizQuestionsPreview";
import { matrixTones } from "./ContestMatrixGrid";
import { ContestCompareDialog, type CompareItem } from "./ContestCompareDialog";

/** What the panel shows: one copy of a paper (its PDF), or a quiz (its questions). */
type Item = CompareItem & { paper?: MatrixPaper };

/** A copy's key on its source site page. */
const fileKey = (file: SourceCandidateFile) => `${file.path ?? file.url}${file.pages ? `#${file.pages[0]}-${file.pages[1]}` : ""}`;
const fileName = (file: CatalogFile) => (file.path ?? file.url).split("/").pop() ?? file.url;

/**
 * What can be shown: a converted paper's quizzes (its source copies are details of the quiz), an unconverted
 * paper's copies (to choose the best), then the slot's quizzes no paper matches.
 */
function cellItems(cell: MatrixCell, paperName: (paper: MatrixPaper) => string, copy: StructureCopy["matrix"], sources = false): Item[] {
  const matched = new Set(cell.papers.flatMap(paper => paper.quizzes));
  return [
    ...cell.papers.flatMap(paper => [
      ...paper.quizzes.map(quiz => quizItem(quiz, copy, paper, paperName(paper))),
      ...paper.quizzes.length && !sources ? [] : paper.copies.map(file => fileItem(file, paper, paperName(paper))),
    ]),
    ...[...cell.quizzes.filter(quiz => !matched.has(quiz)), ...cell.extras].map(quiz => quizItem(quiz, copy)),
  ];
}
const quizItem = (quiz: PlacedQuiz, copy: StructureCopy["matrix"], paper?: MatrixPaper, name?: string): Item =>
  ({ key: quizItemKey(quiz), kind: "quiz", quiz, paper, label: [name, fill(copy.quizItem, { title: quiz.title })].filter(Boolean).join(" · ") });
const fileItem = (file: CatalogFile, paper?: MatrixPaper, name?: string): Item => ({ key: fileItemKey(file), kind: "file", file, paper,
  label: [name, file.siteName, fileName(file), file.pages && `${file.pages[0]}–${file.pages[1]}`,
    ...(paper?.twins[fileItemKey(file)] ?? []).map(twin => twin.siteName)].filter(Boolean).join(" · ") });

/**
 * One cell of a contest's table, beside it: a dropdown of its papers' quizzes and copies, then the chosen one, a
 * converted quiz's questions or a source file's PDF, with where it comes from and its actions.
 */
export function ContestCellPanel({ cell, slot, topicId, folder, copy, coverage, sourceCopy, compareHost, chosen, onChoose, onNavigate, onHeld, onMark, onDistinct, onConverting, onClose }: {
  cell: MatrixCell; slot: string; topicId?: string; folder: string; copy: StructureCopy; coverage: CoverageCopy; sourceCopy: typeof en.sourceSites;
  /** Where the comparison opens, in place of the table. */
  compareHost: HTMLElement | null;
  /** The quiz or copy shown (from the route), and choosing another. */
  chosen?: string; onChoose(key: string): void;
  onNavigate(route: string): void; onHeld?(held: boolean): Promise<void>;
  /** Marks `item` as a duplicate of `keep`, or (keep null) no longer; absent where marks cannot be saved. */
  onMark?(item: string, keep: string | null): Promise<void>;
  /** Marks two of the cell's quizzes or copies as different papers (both kept), or no longer. */
  onDistinct?(a: string, b: string, distinct: boolean): Promise<void>;
  /** Import jobs started from here, so the table is read again when they finish. */
  onConverting(jobIds: string[]): void;
  onClose(): void;
}) {
  const text = copy.matrix;
  const toast = ui.useToast();
  const [converting, setConverting] = useState(false);
  const paperName = (paper: MatrixPaper) => paper.name ? paper.name.replace(/#(\d+)/, (_, n: string) => fill(text.exam, { number: n })) : text.thePaper;
  const items = cellItems(cell, paperName, text);
  // To compare: every quiz and every copy, a converted paper's source PDFs too; and what marks name.
  const compareItems = cellItems(cell, paperName, text, true);
  const [comparing, setComparing] = useState(false);
  const labelOf = (key: string) => compareItems.find(entry => entry.key === key)?.label
    ?? cell.marked.map(entry => entry.quiz ? quizItem(entry.quiz, text) : fileItem(entry.file!)).find(entry => entry.key === key)?.label ?? key;
  // A converted quiz first, else the first copy found (the panel is keyed by its cell, so another cell starts over).
  const item = items.find(entry => entry.key === chosen) ?? items[0];
  const convert = async (file: CatalogFile) => {
    setConverting(true);
    try {
      const placed = await window.getgo.placeContestSourceFile(folder, file.path!, { level: topicId!, year: cell.year }, file.pages);
      const before = new Set((await window.getgo.getBackgroundJobs()).jobs.map(job => job.id));
      const after = await window.getgo.startArchiveV3Import({ includeFiles: [placed], aiProvider: "auto", dynamic: false });
      onConverting(after.jobs.map(job => job.id).filter(id => !before.has(id)));
      toast.show({ title: coverage.convertStarted, description: coverage.convertStartedDescription, job: true });
    } catch (cause) { toast.show({ title: coverage.convertFailed, description: errorText(cause), variant: "error" }); }
    finally { setConverting(false); }
  };
  const held = onHeld && (cell.status === "missing" || cell.status === "not-held");
  const fileActions = (file: CatalogFile, paper?: MatrixPaper, site = onSitePage(file, paper?.twins[fileItemKey(file)])) => <>
    {!paper?.quizzes.length && topicId && file.path && <ui.Button variant="icon" icon={<FileInput />} disabled={converting}
      aria-label={coverage.convert} title={fill(coverage.convertHelp, { folder: folder.toLowerCase() })} onClick={() => void convert(file)} />}
    {/* A backup's file has no site page: an identical copy on a source site opens instead, else no button. */}
    {site && <ui.Button variant="icon" icon={<Table2 />} aria-label={text.openInSite} title={`${text.openInSite}: ${site.siteName}`}
      onClick={() => onNavigate(sourceSiteRoute(site.siteId, site.path ? fileKey(site) : site.url))} />}
    {file.url && <ui.Button variant="icon" icon={<Link2 />} aria-label={coverage.openLink} title={`${coverage.openLink}: ${file.url}`}
      onClick={() => void window.getgo.openSourceSiteUrl(file.url).catch(() => undefined)} />}
    {file.path && <ui.Button variant="icon" icon={<FileText />} aria-label={coverage.openPdf} title={coverage.openPdf}
      onClick={() => void window.getgo.openSourcePdf(file.path!).catch(cause => toast.show({ title: coverage.openPdf, description: errorText(cause), variant: "error" }))} />}
  </>;
  // The same file (byte for byte) on other sites: one entry, each place with its own actions.
  const twinLines = (file: CatalogFile, paper?: MatrixPaper) => (paper?.twins[fileItemKey(file)] ?? []).map(twin =>
    <div key={`twin:${fileKey(twin)}`} className="contest-cell-source is-detail">
      <ui.CellText lines={2} muted title={twin.path ?? twin.url}>
        {[fill(text.identicalOn, { site: twin.siteName }), twin.path ? `sources/${twin.path}` : twin.url].join(" · ")}
      </ui.CellText>
      <div className="source-file-panel-actions">{fileActions(twin, paper)}</div>
    </div>);
  return <aside className="source-file-panel contest-cell-panel" aria-label={slot}>
    <header>
      <div className="source-file-panel-title">
        <strong>{slot}</strong>
        <span><ui.StatusBadge tone={matrixTones[cell.status]}>{text.status[cell.status]}</ui.StatusBadge>
          {cell.duplicate && <ui.StatusBadge tone="warning">{text.legend.duplicate}</ui.StatusBadge>}</span>
      </div>
      <div className="source-file-panel-actions">
        {held && <ui.Button variant="icon" icon={cell.status === "missing" ? <CircleOff /> : <RotateCcw />}
          aria-label={cell.status === "missing" ? coverage.markNotHeld : coverage.markExpected} title={cell.status === "missing" ? coverage.markNotHeldHint : coverage.markExpected}
          onClick={() => void onHeld(cell.status === "not-held").catch(cause => toast.show({ title: coverage.markNotHeld, description: errorText(cause), variant: "error" }))} />}
        {compareItems.length > 1 && compareHost && <ui.Button variant="icon" icon={<Columns2 />} aria-label={text.compareOpen} title={text.compareHint} onClick={() => setComparing(true)} />}
        <ui.Button variant="icon" icon={<X />} aria-label={sourceCopy.closePreview} title={sourceCopy.closePreview} onClick={onClose} />
      </div>
      {items.length > 1 && <ui.Select value={item?.key} ariaLabel={text.choose} onValueChange={onChoose}
        options={items.map(entry => ({ value: entry.key, label: entry.label }))} />}
      {item?.kind === "file" && <div className="contest-cell-source">
        <div className="v3-folder-entry-copy">
          <strong>{item.file.siteName}</strong>
          <ui.CellText lines={2} muted title={item.file.path ?? item.file.url}>{item.file.path ? `sources/${item.file.path}` : item.file.url}</ui.CellText>
          {item.file.pages && <span>{[fill(coverage.pages, { from: item.file.pages[0], to: item.file.pages[1] }), item.file.heading].filter(Boolean).join(" · ")}</span>}
          <span>{item.paper?.quizzes.length ? fill(text.convertedTo, { title: item.paper.quizzes.map(quiz => quiz.title).join(", ") }) : text.notConverted}</span>
        </div>
        <div className="source-file-panel-actions">{fileActions(item.file, item.paper)}</div>
      </div>}
      {item?.kind === "file" && twinLines(item.file, item.paper)}
      {item?.kind === "quiz" && <div className="contest-cell-source">
        <div className="v3-folder-entry-copy"><strong>{item.quiz.title}</strong><ui.CellText lines={1} muted>{item.quiz.quizId}</ui.CellText></div>
        {item.quiz.route && <ui.Button variant="outline" icon={<ExternalLink />} onClick={() => onNavigate(item.quiz.route!)}>{coverage.openQuiz}</ui.Button>}
      </div>}
      {/* A converted paper's source copies: where each is, and its actions. */}
      {item?.kind === "quiz" && item.paper?.copies.map(file => <div key={fileKey(file)} className="contest-cell-source is-detail">
        <ui.CellText lines={2} muted title={file.path ?? file.url}>
          {[fill(text.sourceOf, { site: file.siteName }), file.path ? `sources/${file.path}` : file.url,
            file.pages && fill(coverage.pages, { from: file.pages[0], to: file.pages[1] })].filter(Boolean).join(" · ")}
        </ui.CellText>
        <div className="source-file-panel-actions">{fileActions(file, item.paper)}</div>
      </div>).flatMap((line, index) => [line, twinLines(item.paper!.copies[index], item.paper)])}
      {cell.marked.length + cell.distinct.length > 0 && <div className="contest-cell-marked">
        <strong>{text.markedTitle}</strong>
        {cell.distinct.map(([a, b]) => <div key={pairKey(a, b)} className="contest-cell-source is-detail">
          <ui.CellText lines={2} muted>{fill(text.distinctOf, { a: labelOf(a), b: labelOf(b) })}</ui.CellText>
          {onDistinct && <ui.Button variant="icon" icon={<Undo2 />} aria-label={text.undistinct} title={text.undistinct}
            onClick={() => void onDistinct(a, b, false).catch(cause => toast.show({ title: text.unmarkFailed, description: errorText(cause), variant: "error" }))} />}
        </div>)}
        {cell.marked.map(entry => <div key={entry.key} className="contest-cell-source is-detail">
          <ui.CellText lines={2} muted>{fill(text.markedOf, { item: labelOf(entry.key), keep: labelOf(entry.keep) })}</ui.CellText>
          {onMark && <ui.Button variant="icon" icon={<Undo2 />} aria-label={text.unmark} title={text.unmark}
            onClick={() => void onMark(entry.key, null).catch(cause => toast.show({ title: text.unmarkFailed, description: errorText(cause), variant: "error" }))} />}
        </div>)}
      </div>}
    </header>
    {comparing && compareHost && createPortal(<ContestCompareDialog items={compareItems} first={item?.key} copy={text.compare} sourceCopy={sourceCopy}
      actions={entry => entry.kind === "file" ? fileActions(entry.file, (entry as Item).paper)
        : entry.quiz.route && <ui.Button variant="icon" icon={<ExternalLink />} aria-label={coverage.openQuiz} title={coverage.openQuiz} onClick={() => onNavigate(entry.quiz.route!)} />}
      onKeep={onMark ? (keep, duplicate) => onMark(duplicate.key, keep.key) : undefined}
      distinct={new Set(cell.distinct.map(pair => pairKey(...pair)))} onDistinct={onDistinct} onClose={() => setComparing(false)} />, compareHost)}
    <div className="source-file-panel-pdf">
      {!item ? <ui.EmptyState scope="section" title={text.noPapers} description={text.statusHint[cell.status]} />
        : item.kind === "file" ? <SourcePdfPreview pdf={item.file.path?.toLowerCase().endsWith(".pdf") ? item.file.path : ""} page={item.file.pages?.[0]}
          title={fileName(item.file)} missing={item.file.path ? sourceCopy.previewNotPdf : sourceCopy.previewNotDownloaded} copy={sourceCopy} />
        : item.quiz.manifestPath ? <QuizQuestionsPreview manifestPath={item.quiz.manifestPath} loading={text.quizLoading} failed={text.quizFailed} empty={text.quizEmpty} />
        : <ui.EmptyState scope="section" title={text.quizFailed} />}
    </div>
  </aside>;
}
