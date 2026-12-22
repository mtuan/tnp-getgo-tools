import { useEffect, useState, type ReactNode } from "react";
import * as ui from "../../../../shared/ui";
import type { CatalogFile } from "../../domain/contest-source-candidates";
import type { PlacedQuiz } from "../../domain/contest-coverage";
import { pairQuestions, pairTotals, type PairState } from "../../domain/quiz-compare";
import { SourcePdfPreview } from "../../../source-sites/components/SourcePdfPreview";
import type en from "../../../../shared/localization/en.json";
import type { ContestQuizQuestionRecord } from "../../../../shared/domain/models";
import { fill } from "../quiz-manager/contest-coverage-copy";
import { QuizQuestionCard, QuizQuestionsPreview, comparedQuestion, useQuizQuestions } from "./QuizQuestionsPreview";

/** Something of a cell to compare: a converted quiz, or one copy of a source paper. */
export type CompareItem = { key: string; label: string } & ({ kind: "file"; file: CatalogFile } | { kind: "quiz"; quiz: PlacedQuiz });

type CompareCopy = typeof en.contestStructure.matrix.compare;

const pairTones: Record<PairState, "success" | "warning" | "danger" | "neutral"> = { same: "success", text: "warning", answer: "danger", left: "neutral", right: "neutral" };
const fileName = (file: CatalogFile) => (file.path ?? file.url).split("/").pop() ?? file.url;

/** One side: a quiz's questions, or a copy's PDF at its pages. */
function ComparePane({ item, copy, sourceCopy, opened }: { item: CompareItem; copy: CompareCopy; sourceCopy: typeof en.sourceSites; opened: boolean }) {
  if (item.kind === "file") return !opened ? <ui.PageLoading label={copy.loading} /> : <SourcePdfPreview pdf={item.file.path?.toLowerCase().endsWith(".pdf") ? item.file.path : ""} page={item.file.pages?.[0]}
    title={fileName(item.file)} missing={item.file.path ? sourceCopy.previewNotPdf : sourceCopy.previewNotDownloaded} copy={sourceCopy} />;
  return item.quiz.manifestPath ? <QuizQuestionsPreview manifestPath={item.quiz.manifestPath} loading={copy.loading} failed={copy.failed} empty={copy.empty} />
    : <ui.EmptyState scope="section" title={copy.failed} />;
}

/** Two quizzes question by question: the same question side by side (paired by its words), with how they differ. */
function QuizPairs({ left, right, copy }: { left: PlacedQuiz; right: PlacedQuiz; copy: CompareCopy }) {
  const a = useQuizQuestions(left.manifestPath);
  const b = useQuizQuestions(right.manifestPath);
  if (a.error || b.error) return <ui.EmptyState scope="section" title={copy.failed} description={a.error ?? b.error ?? ""} />;
  if (!a.records || !b.records) return <ui.PageLoading label={copy.loading} />;
  const [leftRecords, rightRecords] = [a.records, b.records];
  const rows = pairQuestions(a.records.map(comparedQuestion), b.records.map(comparedQuestion));
  const totals = pairTotals(rows);
  const card = (records: ContestQuizQuestionRecord[], index: number | undefined, quiz: PlacedQuiz) => index === undefined
    ? <div className="contest-compare-missing">{copy.noPair}</div>
    : <QuizQuestionCard record={records[index]} number={index + 1} manifestPath={quiz.manifestPath!} />;
  return <div className="contest-compare-pairs">
    <div className="contest-structure-summary">
      {(Object.keys(totals) as PairState[]).map(state => totals[state] > 0 &&
        <ui.StatusBadge key={state} tone={pairTones[state]}>{fill(copy.total[state], { count: totals[state] })}</ui.StatusBadge>)}
    </div>
    {rows.map(row => <div key={`${row.left ?? "-"}|${row.right ?? "-"}`} className={`contest-compare-row is-${row.state}`}>
      <div className="contest-compare-row-state"><ui.StatusBadge tone={pairTones[row.state]}>{copy.state[row.state]}</ui.StatusBadge></div>
      {card(leftRecords, row.left, left)}
      {card(rightRecords, row.right, right)}
    </div>)}
  </div>;
}

/**
 * Two things of one cell side by side, to tell whether they are the same paper: two quizzes question by question,
 * or a quiz (or copy) beside a source PDF. Keeping one marks the other as its duplicate; nothing is deleted.
 */
export function ContestCompareDialog({ items, first, copy, sourceCopy, actions, onKeep, onClose }: {
  items: CompareItem[]; first?: string; copy: CompareCopy; sourceCopy: typeof en.sourceSites;
  /** A side's own actions (convert a copy, open its PDF). */
  actions(item: CompareItem): ReactNode;
  /** Absent where marks cannot be saved (a contest with no folder yet). */
  onKeep?(keep: CompareItem, duplicate: CompareItem): Promise<void>;
  onClose(): void;
}) {
  const [leftKey, setLeftKey] = useState(first ?? items[0]?.key ?? "");
  const [rightKey, setRightKey] = useState(items.find(item => item.key !== (first ?? items[0]?.key))?.key ?? "");
  const [busy, setBusy] = useState(false);
  // The PDF viewer lays its page out once, at load: it waits for the dialog's opening animation to end, or it keeps
  // the half-grown size (the page pushed aside and cut off).
  const [opened, setOpened] = useState(false);
  useEffect(() => { const timer = window.setTimeout(() => setOpened(true), 350); return () => window.clearTimeout(timer); }, []);
  const [error, setError] = useState<string | null>(null);
  const left = items.find(item => item.key === leftKey);
  const right = items.find(item => item.key === rightKey);
  const options = items.map(item => ({ value: item.key, label: item.label }));
  const keep = async (kept: CompareItem, other: CompareItem) => {
    setBusy(true);
    setError(null);
    try { await onKeep?.(kept, other); onClose(); } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); } finally { setBusy(false); }
  };
  const same = Boolean(onKeep && left && right && left.key !== right.key);
  const side = (item: CompareItem | undefined, value: string, choose: (key: string) => void, label: string) => <div className="contest-compare-side">
    <ui.Select value={value} ariaLabel={label} onValueChange={choose} options={options} />
    {item && <div className="source-file-panel-actions">{actions(item)}</div>}
  </div>;
  return <ui.DialogFrame presentation="modal" className="contest-compare-dialog" title={copy.title} busy={busy} error={error}
    onClose={onClose} onSubmit={event => event.preventDefault()}
    footer={<>
      <ui.Button variant="outline" onClick={onClose} disabled={busy}>{copy.close}</ui.Button>
      <ui.Button variant="outline" disabled={!same || busy} title={copy.keepHint} onClick={() => void keep(left!, right!)}>{copy.keepLeft}</ui.Button>
      <ui.Button variant="outline" disabled={!same || busy} title={copy.keepHint} onClick={() => void keep(right!, left!)}>{copy.keepRight}</ui.Button>
    </>}>
    <div className="contest-compare-heads">
      {side(left, leftKey, setLeftKey, copy.left)}
      {side(right, rightKey, setRightKey, copy.right)}
    </div>
    {left && right && (left.kind === "quiz" && right.kind === "quiz" && left.key !== right.key
      ? <QuizPairs left={left.quiz} right={right.quiz} copy={copy} />
      : <div className="contest-compare-panes">
        <div className="source-file-panel-pdf"><ComparePane key={left.key} item={left} copy={copy} sourceCopy={sourceCopy} opened={opened} /></div>
        <div className="source-file-panel-pdf"><ComparePane key={right.key} item={right} copy={copy} sourceCopy={sourceCopy} opened={opened} /></div>
      </div>)}
  </ui.DialogFrame>;
}
