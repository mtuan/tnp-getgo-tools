import { Check } from "lucide-react";
import * as ui from "../../../../shared/ui";

export function QuizReviewToggle({
  reviewed,
  pending,
  disabled,
  reviewedLabel,
  pendingLabel,
  onToggle,
}: {
  reviewed: boolean;
  pending: boolean;
  disabled: boolean;
  reviewedLabel: string;
  pendingLabel: string;
  onToggle(): void;
}) {
  const label = reviewed ? pendingLabel : reviewedLabel;
  return (
    <ui.Button
      variant="icon"
      className={`quiz-review-check${reviewed ? " is-reviewed" : ""}`}
      title={label}
      aria-label={label}
      aria-pressed={reviewed}
      icon={<Check size={16} />}
      loading={pending}
      disabled={disabled}
      onClick={onToggle}
    />
  );
}
