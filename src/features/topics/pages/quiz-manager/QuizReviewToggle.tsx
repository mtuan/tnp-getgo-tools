import { Check } from "lucide-react";
import type { MouseEvent } from "react";
import * as ui from "../../../../shared/ui";
import { reviewAdvanceRequested } from "../../../../shared/ui/question-navigation";

export function QuizReviewToggle({
  reviewed: reviewedStage,
  ignoredLabel,
  pending,
  disabled,
  reviewedLabel,
  pendingLabel,
  onToggle,
}: {
  reviewed: boolean;
  /** Set while the sync leaves the question out: the tick is off, whatever its review state, and says why. */
  ignoredLabel?: string;
  pending: boolean;
  disabled: boolean;
  reviewedLabel: string;
  pendingLabel: string;
  onToggle(advanceToNextUnreviewed: boolean): void;
}) {
  const reviewed = reviewedStage && !ignoredLabel;
  const label = ignoredLabel ?? (reviewed ? pendingLabel : reviewedLabel);
  return (
    <ui.Button
      variant="icon"
      className={`quiz-review-check${reviewed ? " is-reviewed" : ""}`}
      title={label}
      aria-label={label}
      aria-pressed={reviewed}
      icon={<Check size={16} />}
      loading={pending}
      disabled={disabled || Boolean(ignoredLabel)}
      onClick={(event: MouseEvent<HTMLButtonElement>) => onToggle(reviewAdvanceRequested(event))}
    />
  );
}
