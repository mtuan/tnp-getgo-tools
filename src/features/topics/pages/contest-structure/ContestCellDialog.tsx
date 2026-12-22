import { useState } from "react";
import { CircleOff, ExternalLink, FileInput, FileText, Link2, RotateCcw, Table2 } from "lucide-react";
import * as ui from "../../../../shared/ui";
import type { PlacedQuiz } from "../../domain/contest-coverage";
import type { CatalogFile } from "../../domain/contest-source-candidates";
import type { MatrixCell, MatrixPaper } from "../../domain/contest-matrix";
import { sourceSiteRoute } from "../../../source-sites/domain/source-site-routes";
import { errorText, fill, type CoverageCopy } from "../quiz-manager/contest-coverage-copy";
import type { StructureCopy } from "./StructureSourcesDialog";

/** One copy of a paper, with the paper it is. */
type Row = { paper: MatrixPaper; file: CatalogFile; index: number };

const fileKey = (file: CatalogFile) => `${file.path ?? file.url}${file.pages ? `#${file.pages[0]}-${file.pages[1]}` : ""}`;

/**
 * One cell of a contest's table: each paper found on the source sites with every copy of it (which site, where it
 * is kept, which pages of a compilation) and whether it is converted, then the slot's quizzes. A missing cell can
 * be marked as not held; a paper not converted yet can be converted into the slot when the grade has its topic.
 */
export function ContestCellDialog({ cell, slot, topicId, folder, copy, coverage, onNavigate, onHeld, onClose }: {
  cell: MatrixCell; slot: string; topicId?: string; folder: string; copy: StructureCopy; coverage: CoverageCopy;
  onNavigate(route: string): void; onHeld?(held: boolean): Promise<void>; onClose(): void;
}) {
  const text = copy.matrix;
  const toast = ui.useToast();
  const [error, setError] = useState<string | null>(null);
  const [converting, setConverting] = useState<string | null>(null);
  const rows: Row[] = cell.papers.flatMap(paper => paper.copies.map((file, index) => ({ paper, file, index })));
  const paperName = (paper: MatrixPaper) => paper.name ? fill(text.paperName, { name: paper.name.replace(/#(\d+)/, (_, n) => fill(text.exam, { number: n })) }) : text.thePaper;
  const go = (route: string) => { onClose(); onNavigate(route); };
  const convert = async (file: CatalogFile) => {
    setConverting(fileKey(file));
    try {
      const placed = await window.getgo.placeContestSourceFile(folder, file.path!, { level: topicId!, year: cell.year }, file.pages);
      await window.getgo.startArchiveV3Import({ includeFiles: [placed], aiProvider: "auto", dynamic: false });
      toast.show({ title: coverage.convertStarted, description: coverage.convertStartedDescription, job: true });
    } catch (cause) { toast.show({ title: coverage.convertFailed, description: errorText(cause), variant: "error" }); }
    finally { setConverting(null); }
  };
  const quizLink = (quiz: PlacedQuiz) => <ui.Button key={`${quiz.topicId}/${quiz.quizId}`} variant="text" icon={<ExternalLink />}
    disabled={!quiz.route} title={quiz.quizId} onClick={() => quiz.route && go(quiz.route)}>{quiz.title}</ui.Button>;
  const unmatched = cell.quizzes.filter(quiz => !cell.papers.some(paper => paper.quizzes.includes(quiz)));
  const held = onHeld && (cell.status === "missing" || cell.status === "not-held");
  return <ui.DialogFrame presentation="modal" className="contest-coverage-missing" title={slot} description={text.statusHint[cell.status]}
    busy={false} error={error} onClose={onClose} onSubmit={event => event.preventDefault()}
    footer={<>
      {held && <div className="delete-action"><ui.Button variant="outline" icon={cell.status === "missing" ? <CircleOff /> : <RotateCcw />}
        onClick={() => void onHeld(cell.status === "not-held").then(onClose, cause => setError(errorText(cause)))}>
        {cell.status === "missing" ? coverage.markNotHeld : coverage.markExpected}</ui.Button></div>}
      <ui.Button variant="solid" onClick={onClose}>{coverage.close}</ui.Button>
    </>}>
    {rows.length > 0 && <ui.DataTable<Row> rows={rows} rowKey={row => `${row.paper.key}/${fileKey(row.file)}/${row.index}`} ariaLabel={slot}
      emptyText={text.noPapers} emptyScope="section" columns={[
        { key: "paper", title: text.paper, width: 150, render: row => row.index ? "" : <div className="v3-folder-entry-copy">
          <strong>{paperName(row.paper)}</strong>
          {row.paper.copies.length > 1 && <ui.StatusBadge tone="warning">{fill(text.copies, { count: row.paper.copies.length })}</ui.StatusBadge>}
        </div> },
        { key: "source", title: text.source, render: row => <div className="v3-folder-entry-copy contest-coverage-file">
          <strong>{row.file.siteName}</strong>
          <ui.CellText lines={2} muted title={row.file.path ?? row.file.url}>{row.file.path ? `sources/${row.file.path}` : row.file.url}</ui.CellText>
          {row.file.pages && <span className="contest-coverage-file-part" title={row.file.heading}>
            {[fill(coverage.pages, { from: row.file.pages[0], to: row.file.pages[1] }), row.file.heading].filter(Boolean).join(" · ")}</span>}
        </div> },
        { key: "converted", title: text.converted, width: 200, render: row => row.index ? "" : row.paper.quizzes.length
          ? <div className="v3-folder-entry-copy">{row.paper.quizzes.map(quizLink)}</div>
          : <ui.StatusBadge tone="primary">{text.notConverted}</ui.StatusBadge> },
        { key: "actions", title: "", role: "actions", width: 160, align: "right", render: row => <div className="source-site-file-actions">
          {!row.paper.quizzes.length && topicId && row.file.path && <ui.TableActionButton variant="outline" icon={<FileInput />}
            loading={converting === fileKey(row.file)} disabled={Boolean(converting)} aria-label={coverage.convert}
            title={fill(coverage.convertHelp, { folder: folder.toLowerCase() })} onClick={() => void convert(row.file)} />}
          <ui.TableActionButton variant="outline" icon={<Table2 />} aria-label={text.openInSite} title={text.openInSite}
            onClick={() => go(sourceSiteRoute(row.file.siteId, row.file.path ? fileKey(row.file) : row.file.url))} />
          {row.file.url && <ui.TableActionButton variant="outline" icon={<Link2 />} aria-label={coverage.openLink} title={`${coverage.openLink}: ${row.file.url}`}
            onClick={() => void window.getgo.openSourceSiteUrl(row.file.url).catch(() => undefined)} />}
          {row.file.path && <ui.TableActionButton variant="outline" icon={<FileText />} aria-label={coverage.openPdf} title={coverage.openPdf}
            onClick={() => void window.getgo.openSourcePdf(row.file.path!).catch(cause => setError(errorText(cause)))} />}
        </div> },
      ]} />}
    {!rows.length && !cell.quizzes.length && <ui.EmptyState scope="section" title={text.noPapers} />}
    {(unmatched.length > 0 || cell.extras.length > 0) && <section className="contest-cell-quizzes">
      <h3>{text.quizzesNoSource}</h3>
      <div className="v3-folder-entry-copy">{[...unmatched, ...cell.extras].map(quizLink)}</div>
    </section>}
  </ui.DialogFrame>;
}
