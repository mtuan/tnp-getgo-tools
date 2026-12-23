import { CircleOff, Columns2, RotateCcw, Undo2, X } from "lucide-react";
import * as ui from "../../../../shared/ui";
import { pairKey } from "../../domain/contest-coverage";
import type { MatrixCell } from "../../domain/contest-matrix";
import { errorText, fill, type CoverageCopy } from "../quiz-manager/contest-coverage-copy";
import type { StructureCopy } from "./StructureSourcesDialog";
import type en from "../../../../shared/localization/en.json";
import { CellItemPreview, cellItems, itemHeading, itemTooltip, useCellItemActions, type ItemView } from "./contest-cell-items";

/**
 * One cell of a contest's table, beside it: the chosen quiz or copy (a converted quiz's questions or a source file's
 * PDF) with its actions; the cell itself (no item chosen) also lists its marks, to undo.
 */
export function ContestCellPanel({ cell, slot, topicId, folder, copy, coverage, sourceCopy, chosen, view, onView, onNavigate, onHeld, onMark, onDistinct, onConverting, onCompare, onClose }: {
  cell: MatrixCell; slot: string; topicId?: string; folder: string; copy: StructureCopy; coverage: CoverageCopy; sourceCopy: typeof en.sourceSites;
  /** The quiz or copy shown (from the route; a badge of the table chooses it). */
  chosen?: string;
  /** A converted quiz shown as its questions or as its source PDF; kept from one badge to the next. */
  view: ItemView; onView(view: ItemView): void;
  onNavigate(route: string): void; onHeld?(held: boolean): Promise<void>;
  /** Undoes a duplicate mark; absent where marks cannot be saved. */
  onMark?(item: string, keep: string | null): Promise<void>;
  /** Undoes a pair checked as different papers. */
  onDistinct?(a: string, b: string, distinct: boolean): Promise<void>;
  /** Import jobs started from here, so the table is read again when they finish. */
  onConverting(jobIds: string[]): void;
  /** Opens the cell's comparison, in place of the table. */
  onCompare(): void;
  onClose(): void;
}) {
  const text = copy.matrix;
  const toast = ui.useToast();
  const { itemActions } = useCellItemActions({ cell, folder, topicId, copy, coverage, onNavigate, onConverting });
  const items = cellItems(cell, text);
  // To compare: every quiz and every copy, a converted paper's source PDFs too; and what marks name.
  const everything = cellItems(cell, text, { sources: true, marked: true });
  const labelOf = (key: string) => everything.find(entry => entry.key === key)?.label ?? key;
  // A converted quiz first, else the first copy found (the panel is keyed by its cell, so another cell starts over).
  const item = items.find(entry => entry.key === chosen) ?? items[0];
  const held = onHeld && (cell.status === "missing" || cell.status === "not-held");
  const failed = (cause: unknown) => toast.show({ title: text.unmarkFailed, description: errorText(cause), variant: "error" });
  return <aside className="source-file-panel contest-cell-panel" aria-label={slot}>
    <header>
      {/* One title: the quiz, or the PDF (with its pages); where it sits and its source are in the tooltip and icons. */}
      <div className="source-file-panel-title"><strong title={itemTooltip(item, slot)}>{item ? itemHeading(item, coverage) : slot}</strong></div>
      <div className="source-file-panel-actions">
        {item && itemActions(item, view, onView)}
        {held && <ui.Button variant="icon" icon={cell.status === "missing" ? <CircleOff /> : <RotateCcw />}
          aria-label={cell.status === "missing" ? coverage.markNotHeld : coverage.markExpected} title={cell.status === "missing" ? coverage.markNotHeldHint : coverage.markExpected}
          onClick={() => void onHeld(cell.status === "not-held").catch(cause => toast.show({ title: coverage.markNotHeld, description: errorText(cause), variant: "error" }))} />}
        {everything.length > 1 && <ui.Button variant="icon" icon={<Columns2 />} aria-label={text.compareOpen} title={text.compareHint} onClick={() => onCompare()} />}
        <ui.Button variant="icon" icon={<X />} aria-label={sourceCopy.closePreview} title={sourceCopy.closePreview} onClick={onClose} />
      </div>
      {/* The cell itself (clicked outside its badges): its marks, to undo. */}
      {!chosen && cell.marked.length + cell.distinct.length > 0 && <div className="contest-cell-marked">
        <strong>{text.markedTitle}</strong>
        {cell.distinct.map(([a, b]) => <div key={pairKey(a, b)} className="contest-cell-source is-detail">
          <ui.CellText lines={2} muted>{fill(text.distinctOf, { a: labelOf(a), b: labelOf(b) })}</ui.CellText>
          {onDistinct && <ui.Button variant="icon" icon={<Undo2 />} aria-label={text.undistinct} title={text.undistinct}
            onClick={() => void onDistinct(a, b, false).catch(failed)} />}
        </div>)}
        {cell.marked.map(entry => <div key={entry.key} className="contest-cell-source is-detail">
          <ui.CellText lines={2} muted>{fill(text.markedOf, { item: labelOf(entry.key), keep: labelOf(entry.keep) })}</ui.CellText>
          {onMark && <ui.Button variant="icon" icon={<Undo2 />} aria-label={text.unmark} title={text.unmark}
            onClick={() => void onMark(entry.key, null).catch(failed)} />}
        </div>)}
      </div>}
    </header>
    <div className="source-file-panel-pdf">
      {item ? <CellItemPreview item={item} view={view} copy={text} sourceCopy={sourceCopy} />
        : <ui.EmptyState scope="section" title={text.noPapers} description={text.statusHint[cell.status]} />}
    </div>
  </aside>;
}
