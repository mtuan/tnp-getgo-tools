import { useState } from "react";
import { CircleOff, ExternalLink, FileInput, FileText, Link2, RotateCcw, Table2, X } from "lucide-react";
import * as ui from "../../../../shared/ui";
import type { PlacedQuiz } from "../../domain/contest-coverage";
import type { CatalogFile } from "../../domain/contest-source-candidates";
import type { MatrixCell, MatrixPaper } from "../../domain/contest-matrix";
import { sourceSiteRoute } from "../../../source-sites/domain/source-site-routes";
import { SourcePdfPreview } from "../../../source-sites/components/SourcePdfPreview";
import { errorText, fill, type CoverageCopy } from "../quiz-manager/contest-coverage-copy";
import type { StructureCopy } from "./StructureSourcesDialog";
import type en from "../../../../shared/localization/en.json";
import { QuizQuestionsPreview } from "./QuizQuestionsPreview";
import { matrixTones } from "./ContestMatrixGrid";

/** What the panel shows: one copy of a paper (its PDF), or a quiz (its questions). */
type Item = { key: string; label: string; paper?: MatrixPaper } & ({ kind: "file"; file: CatalogFile } | { kind: "quiz"; quiz: PlacedQuiz });

const fileKey = (file: CatalogFile) => `${file.path ?? file.url}${file.pages ? `#${file.pages[0]}-${file.pages[1]}` : ""}`;
const quizKey = (quiz: PlacedQuiz) => `quiz:${quiz.topicId}/${quiz.quizId}`;
const fileName = (file: CatalogFile) => (file.path ?? file.url).split("/").pop() ?? file.url;

/**
 * What can be shown: a converted paper's quizzes (its source copies are details of the quiz), an unconverted
 * paper's copies (to choose the best), then the slot's quizzes no paper matches.
 */
function cellItems(cell: MatrixCell, paperName: (paper: MatrixPaper) => string, copy: StructureCopy["matrix"]): Item[] {
  const matched = new Set(cell.papers.flatMap(paper => paper.quizzes));
  return [
    ...cell.papers.flatMap(paper => [
      ...paper.quizzes.map(quiz => ({ key: quizKey(quiz), kind: "quiz" as const, quiz, paper, label: `${paperName(paper)} · ${fill(copy.quizItem, { title: quiz.title })}` })),
      ...paper.quizzes.length ? [] : paper.copies.map(file => ({ key: fileKey(file), kind: "file" as const, file, paper,
        label: [paperName(paper), file.siteName, fileName(file), file.pages && `${file.pages[0]}–${file.pages[1]}`].filter(Boolean).join(" · ") })),
    ]),
    ...[...cell.quizzes.filter(quiz => !matched.has(quiz)), ...cell.extras].map(quiz => ({ key: quizKey(quiz), kind: "quiz" as const, quiz, label: fill(copy.quizItem, { title: quiz.title }) })),
  ];
}

/**
 * One cell of a contest's table, beside it: a dropdown of its papers' quizzes and copies, then the chosen one, a
 * converted quiz's questions or a source file's PDF, with where it comes from and its actions.
 */
export function ContestCellPanel({ cell, slot, topicId, folder, copy, coverage, sourceCopy, onNavigate, onHeld, onClose }: {
  cell: MatrixCell; slot: string; topicId?: string; folder: string; copy: StructureCopy; coverage: CoverageCopy; sourceCopy: typeof en.sourceSites;
  onNavigate(route: string): void; onHeld?(held: boolean): Promise<void>; onClose(): void;
}) {
  const text = copy.matrix;
  const toast = ui.useToast();
  const [converting, setConverting] = useState(false);
  const paperName = (paper: MatrixPaper) => paper.name ? paper.name.replace(/#(\d+)/, (_, n: string) => fill(text.exam, { number: n })) : text.thePaper;
  const items = cellItems(cell, paperName, text);
  // A converted quiz first, else the first copy found (the panel is keyed by its cell, so another cell starts over).
  const [chosen, setChosen] = useState(items[0]?.key ?? "");
  const item = items.find(entry => entry.key === chosen) ?? items[0];
  const convert = async (file: CatalogFile) => {
    setConverting(true);
    try {
      const placed = await window.getgo.placeContestSourceFile(folder, file.path!, { level: topicId!, year: cell.year }, file.pages);
      await window.getgo.startArchiveV3Import({ includeFiles: [placed], aiProvider: "auto", dynamic: false });
      toast.show({ title: coverage.convertStarted, description: coverage.convertStartedDescription, job: true });
    } catch (cause) { toast.show({ title: coverage.convertFailed, description: errorText(cause), variant: "error" }); }
    finally { setConverting(false); }
  };
  const held = onHeld && (cell.status === "missing" || cell.status === "not-held");
  const fileActions = (file: CatalogFile, paper?: MatrixPaper) => <>
    {!paper?.quizzes.length && topicId && file.path && <ui.Button variant="icon" icon={<FileInput />} disabled={converting}
      aria-label={coverage.convert} title={fill(coverage.convertHelp, { folder: folder.toLowerCase() })} onClick={() => void convert(file)} />}
    <ui.Button variant="icon" icon={<Table2 />} aria-label={text.openInSite} title={text.openInSite}
      onClick={() => onNavigate(sourceSiteRoute(file.siteId, file.path ? fileKey(file) : file.url))} />
    {file.url && <ui.Button variant="icon" icon={<Link2 />} aria-label={coverage.openLink} title={`${coverage.openLink}: ${file.url}`}
      onClick={() => void window.getgo.openSourceSiteUrl(file.url).catch(() => undefined)} />}
    {file.path && <ui.Button variant="icon" icon={<FileText />} aria-label={coverage.openPdf} title={coverage.openPdf}
      onClick={() => void window.getgo.openSourcePdf(file.path!).catch(cause => toast.show({ title: coverage.openPdf, description: errorText(cause), variant: "error" }))} />}
  </>;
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
        <ui.Button variant="icon" icon={<X />} aria-label={sourceCopy.closePreview} title={sourceCopy.closePreview} onClick={onClose} />
      </div>
      {items.length > 1 && <ui.Select value={item?.key} ariaLabel={text.choose} onValueChange={setChosen}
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
      </div>)}
    </header>
    <div className="source-file-panel-pdf">
      {!item ? <ui.EmptyState scope="section" title={text.noPapers} description={text.statusHint[cell.status]} />
        : item.kind === "file" ? <SourcePdfPreview pdf={item.file.path?.toLowerCase().endsWith(".pdf") ? item.file.path : ""} page={item.file.pages?.[0]}
          title={fileName(item.file)} missing={item.file.path ? sourceCopy.previewNotPdf : sourceCopy.previewNotDownloaded} copy={sourceCopy} />
        : item.quiz.manifestPath ? <QuizQuestionsPreview manifestPath={item.quiz.manifestPath} loading={text.quizLoading} failed={text.quizFailed} empty={text.quizEmpty} />
        : <ui.EmptyState scope="section" title={text.quizFailed} />}
    </div>
  </aside>;
}
