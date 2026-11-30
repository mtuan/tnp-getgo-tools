import { Check, X } from "lucide-react";
import * as ui from "../../../shared/ui";
import type { QuestionContentMatchResult } from "../domain/question-comparison";

export type MatchCopy = {
  originalContentMatched: string;
  originalContentPartiallyMatched: string;
  originalContentDifferent: string;
  originalContentMatchedDescription: string;
  originalContentPartiallyMatchedDescription: string;
  originalContentDifferentDescription: string;
  englishLanguage: string;
  vietnameseLanguage: string;
  originalContentPresentationMatchedDescription: string;
};

export function QuestionMatchIndicator({ result, copy, onClick }: {
  result: QuestionContentMatchResult | null;
  copy: MatchCopy;
  onClick?(): void;
}) {
  if (!result) return null;
  const state = result.english && result.vietnamese
    ? "full"
    : result.english || result.vietnamese || result.presentationOnly
      ? "partial"
      : "none";
  const language = result.english ? copy.englishLanguage : copy.vietnameseLanguage;
  const description = state === "full"
    ? copy.originalContentMatchedDescription
    : result.presentationOnly
      ? copy.originalContentPresentationMatchedDescription
      : state === "partial"
      ? copy.originalContentPartiallyMatchedDescription.replace("{language}", language)
      : copy.originalContentDifferentDescription;
  const label = state === "full"
    ? copy.originalContentMatched
    : state === "partial"
      ? copy.originalContentPartiallyMatched
      : copy.originalContentDifferent;
  return <ui.StatusBadge
    className="question-match-indicator"
    tone={state === "full" ? "success" : "warning"}
    title={description}
    ariaLabel={description}
    onClick={onClick}
  >
    {state === "none"
      ? <X size={14} aria-hidden="true" />
      : <Check size={14} aria-hidden="true" />}
    <span className="sr-only">{label}</span>
  </ui.StatusBadge>;
}
