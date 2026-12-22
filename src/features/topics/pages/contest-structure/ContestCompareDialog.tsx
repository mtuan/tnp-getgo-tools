import { useState, type ReactNode } from "react";
import * as ui from "../../../../shared/ui";
import type { CatalogFile } from "../../domain/contest-source-candidates";
import { pairKey, type PlacedQuiz } from "../../domain/contest-coverage";
import { SourcePdfPreview } from "../../../source-sites/components/SourcePdfPreview";
import type en from "../../../../shared/localization/en.json";
import { QuizQuestionCard, QuizQuestionsPreview, useQuizQuestions } from "./QuizQuestionsPreview";

/** Something of a cell to compare: a converted quiz, or one copy of a source paper. */
export type CompareItem = { key: string; label: string } & ({ kind: "file"; file: CatalogFile } | { kind: "quiz"; quiz: PlacedQuiz });

type CompareCopy = typeof en.contestStructure.matrix.compare;

const fileName = (file: CatalogFile) => (file.path ?? file.url).split("/").pop() ?? file.url;

/** One side: a quiz's questions, or a copy's PDF at its pages. */
function ComparePane({ item, copy, sourceCopy }: { item: CompareItem; copy: CompareCopy; sourceCopy: typeof en.sourceSites }) {
  if (item.kind === "file") return <SourcePdfPreview pdf={item.file.path?.toLowerCase().endsWith(".pdf") ? item.file.path : ""} page={item.file.pages?.[0]}
    title={fileName(item.file)} missing={item.file.path ? sourceCopy.previewNotPdf : sourceCopy.previewNotDownloaded} copy={sourceCopy} />;
  return item.quiz.manifestPath ? <QuizQuestionsPreview manifestPath={item.quiz.manifestPath} loading={copy.loading} failed={copy.failed} empty={copy.empty} />
    : <ui.EmptyState scope="section" title={copy.failed} />;
}

/** Two quizzes question by question: 1 beside 1, 2 beside 2, …; the longer quiz's extra questions face a blank. */
function QuizPairs({ left, right, copy }: { left: PlacedQuiz; right: PlacedQuiz; copy: CompareCopy }) {
  const a = useQuizQuestions(left.manifestPath);
  const b = useQuizQuestions(right.manifestPath);
  if (a.error || b.error) return <ui.EmptyState scope="section" title={copy.failed} description={a.error ?? b.error ?? ""} />;
  if (!a.records || !b.records) return <ui.PageLoading label={copy.loading} />;
  const sides = [{ records: a.records, quiz: left }, { records: b.records, quiz: right }];
  return <div className="contest-compare-pairs">
    {Array.from({ length: Math.max(a.records.length, b.records.length) }, (_, index) => <div key={index} className="contest-compare-row">
      {sides.map(({ records, quiz }, side) => records[index]
        ? <QuizQuestionCard key={side} record={records[index]} number={index + 1} manifestPath={quiz.manifestPath!} />
        : <div key={side} />)}
    </div>)}
  </div>;
}

/**
 * In the page, not over it: Chrome's PDF viewer does not draw under the modal's fixed layer.
 * Two things of one cell side by side, to tell whether they are the same paper: two quizzes question by question
 * (by number),
 * or a quiz (or copy) beside a source PDF. Keeping one marks the other as its duplicate; keeping both marks the pair
 * as different papers, so the cell stops asking about it. Nothing is deleted.
 */
export function ContestCompareDialog({ items, first, copy, sourceCopy, actions, onKeep, distinct, onDistinct, onClose }: {
  items: CompareItem[]; first?: string; copy: CompareCopy; sourceCopy: typeof en.sourceSites;
  /** A side's own actions (convert a copy, open its PDF). */
  actions(item: CompareItem): ReactNode;
  /** Absent where marks cannot be saved (a contest with no folder yet). */
  onKeep?(keep: CompareItem, duplicate: CompareItem): Promise<void>;
  /** Pairs already checked to be different papers (see pairKey), and marking or unmarking one. */
  distinct: Set<string>;
  onDistinct?(a: string, b: string, distinct: boolean): Promise<void>;
  onClose(): void;
}) {
  const [leftKey, setLeftKey] = useState(first ?? items[0]?.key ?? "");
  const [rightKey, setRightKey] = useState(items.find(item => item.key !== (first ?? items[0]?.key))?.key ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const left = items.find(item => item.key === leftKey);
  const right = items.find(item => item.key === rightKey);
  const options = items.map(item => ({ value: item.key, label: item.label }));
  const save = async (work: () => Promise<void> | undefined, close: boolean) => {
    setBusy(true);
    setError(null);
    try { await work(); if (close) onClose(); } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); } finally { setBusy(false); }
  };
  const keep = (kept: CompareItem, other: CompareItem) => save(() => onKeep?.(kept, other), true);
  const reviewed = Boolean(left && right && left.key !== right.key && distinct.has(pairKey(left.key, right.key)));
  // Why keeping is not possible now, shown on the disabled buttons; else what keeping does.
  const blocked = !left || !right ? copy.keepChoose : left.key === right.key ? copy.keepSame : busy ? copy.keepSaving : "";
  const same = !blocked && Boolean(onKeep);
  const side = (item: CompareItem | undefined, value: string, choose: (key: string) => void, label: string) => <div className="contest-compare-side">
    <ui.Select value={value} ariaLabel={label} onValueChange={choose} options={options} />
    {item && <div className="source-file-panel-actions">{actions(item)}</div>}
  </div>;
  return <ui.DialogFrame presentation="embedded" embeddedFooter className="contest-compare-dialog" title={copy.title} busy={busy} error={error}
    onClose={onClose} onSubmit={event => event.preventDefault()}
    footer={<>
      <ui.Button variant="outline" onClick={onClose} disabled={busy}>{copy.close}</ui.Button>
      <ui.Button variant="outline" disabled={!same || busy} title={(onKeep ? blocked : copy.keepUnavailable) || copy.keepHint} onClick={() => void keep(left!, right!)}>{copy.keepLeft}</ui.Button>
      <ui.Button variant="outline" disabled={!same || busy} title={(onKeep ? blocked : copy.keepUnavailable) || copy.keepHint} onClick={() => void keep(right!, left!)}>{copy.keepRight}</ui.Button>
      {(() => {
        // Both kept: the pair is checked and counts as two papers; it stays open to compare the next pair.
        const why = !onDistinct ? copy.keepUnavailable : blocked;
        return <ui.Button variant="outline" disabled={Boolean(why) || busy} title={why || (reviewed ? copy.keepBothUndoHint : copy.keepBothHint)}
          onClick={() => void save(() => onDistinct?.(left!.key, right!.key, !reviewed), false)}>{reviewed ? copy.keepBothUndo : copy.keepBoth}</ui.Button>;
      })()}
    </>}>
    {reviewed && <ui.StatusBadge tone="success">{copy.reviewedDistinct}</ui.StatusBadge>}
    <div className="contest-compare-heads">
      {side(left, leftKey, setLeftKey, copy.left)}
      {side(right, rightKey, setRightKey, copy.right)}
    </div>
    {left && right && (left.kind === "quiz" && right.kind === "quiz" && left.key !== right.key
      ? <QuizPairs left={left.quiz} right={right.quiz} copy={copy} />
      : <div className="contest-compare-panes">
        <div className="source-file-panel-pdf"><ComparePane key={left.key} item={left} copy={copy} sourceCopy={sourceCopy} /></div>
        <div className="source-file-panel-pdf"><ComparePane key={right.key} item={right} copy={copy} sourceCopy={sourceCopy} /></div>
      </div>)}
  </ui.DialogFrame>;
}
