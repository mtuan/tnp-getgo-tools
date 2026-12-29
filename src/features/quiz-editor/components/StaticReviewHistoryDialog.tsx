import { useMemo, useState } from "react";
import { Undo2 } from "lucide-react";
import type { ContestQuizQuestionRecord } from "../../../shared/domain/models";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import * as ui from "../../../shared/ui";
import { valueDifferences } from "../domain/question-comparison";
import { QuestionDifferencesDialog } from "./QuestionMatchDetailsDialog";

type ReviewHistoryEntry = NonNullable<ContestQuizQuestionRecord["staticReviewHistory"]>[number];

function fieldLabel(path: string, copy: typeof en.quizCompare): string {
  if (path === "category") return copy.staticReviewHistoryCategory;
  if (path === "text.en") return copy.comparisonEnglishText;
  if (path === "text.vi") return copy.comparisonVietnameseText;
  if (path === "assets") return copy.comparisonImages;
  if (path === "explanation.en") return copy.staticReviewHistoryEnglishExplanation;
  if (path === "explanation.vi") return copy.staticReviewHistoryVietnameseExplanation;
  if (path === "explanation.images") return copy.staticReviewHistoryExplanationImages;
  if (path.startsWith("solutions")) return copy.staticReviewHistorySolutions;
  if (path === "answer.type") return copy.comparisonAnswerType;
  if (path === "answer.correct") return copy.comparisonCorrectAnswer;
  if (path === "answer.otherChoiceKey") return copy.comparisonOtherChoice;
  if (path.startsWith("answer.choices."))
    return copy.comparisonChoice.replace("{choice}", path.slice("answer.choices.".length));
  if (path === "answer.choices_vn") return copy.comparisonVietnameseChoices;
  if (path.startsWith("answer.choices_vn."))
    return copy.comparisonVietnameseChoice.replace("{choice}", path.slice("answer.choices_vn.".length));
  return copy.comparisonAnswerField.replace("{field}", path.replace(/^answer\./, ""));
}

function historyLabel(entry: ReviewHistoryEntry, index: number, locale: "en" | "vi", copy: typeof en.quizCompare): string {
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" })
    .format(new Date(entry.changedAt));
  return copy.staticReviewHistoryEntry.replace("{number}", String(index + 1)).replace("{date}", date);
}

export function StaticReviewHistoryDialog({ history, locale, onClose, onUndo }: {
  history: ReviewHistoryEntry[];
  locale: "en" | "vi";
  onClose(): void;
  onUndo(entry: ReviewHistoryEntry, paths: string[]): Promise<void>;
}) {
  const copy = (locale === "vi" ? vi : en).quizCompare;
  const [selectedId, setSelectedId] = useState(history.at(-1)?.id ?? "");
  const selected = history.find(entry => entry.id === selectedId) ?? history.at(-1);
  const options = useMemo(() => history.map((entry, index) => ({
    value: entry.id,
    label: historyLabel(entry, index, locale, copy),
  })), [copy, history, locale]);
  if (!selected) return null;
  const differences = valueDifferences("", selected.before, selected.after);
  const undoCopy = {
    ...copy,
    comparisonFix: copy.staticReviewHistoryUndoField,
  };
  return <QuestionDifferencesDialog
    differences={differences}
    copy={{
      ...undoCopy,
      comparisonDetailsTitle: copy.staticReviewHistoryTitle,
      comparisonDetailsDescription: copy.staticReviewHistoryDescription,
      comparisonDynamicValue: copy.staticReviewHistoryBefore,
      comparisonStaticValue: copy.staticReviewHistoryAfter,
      comparisonDynamicOnly: copy.staticReviewHistoryBeforeOnly,
      comparisonStaticOnly: copy.staticReviewHistoryAfterOnly,
      comparisonNoDifferences: copy.staticReviewHistoryNoDifferences,
    }}
    controls={history.length > 1 ? <ui.Select
      value={selected.id}
      options={options}
      ariaLabel={copy.staticReviewHistorySelect}
      onValueChange={setSelectedId}
    /> : undefined}
    pathLabel={path => fieldLabel(path, copy)}
    newSide="static"
    onClose={onClose}
    actionIcon={<Undo2 size={16} />}
    onFix={difference => onUndo(selected, [difference.path])}
    onFixAll={() => onUndo(selected, differences.map(difference => difference.path))}
    fixAllLabel={copy.staticReviewHistoryUndoAll}
  />;
}
