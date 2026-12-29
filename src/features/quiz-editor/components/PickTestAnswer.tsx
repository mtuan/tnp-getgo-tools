import { Check, X } from "lucide-react";
import { inputAnswerText, orderAnswerValues, togglePickAnswer } from "@tnp/getgo-logics/domain";
import type { IRuntimeQuizQuestion } from "@tnp/getgo-logics/runtime";
import { PreviewValue } from "../../../shared/ui/QuestionPreview";
import type { QuestionTestPhase } from "./QuestionTestAnswer";
import en from "../../../shared/localization/en.json";

/** Picking items in any order. It follows the GetGo app's PickAnswerView in tnp-getgo-web. */
export function PickTestAnswer({ runtime, answer, phase, manifestPath, copy, onChange }: {
  runtime: IRuntimeQuizQuestion;
  answer: string;
  phase: QuestionTestPhase;
  manifestPath: string;
  copy: typeof en.questionTest;
  onChange(answer: string): void;
}) {
  const picked = orderAnswerValues(answer);
  const finished = phase === "finished";
  return <div className="question-test-order question-test-pick" role={finished ? "status" : undefined}>
    <div className="question-test-order-part">
      <div className="question-test-order-row" role="group" aria-label={copy.orderItems}>
        {(runtime.options ?? []).map(({ value }) => {
          const text = inputAnswerText(value, runtime.options, "both");
          const used = picked.includes(value);
          const right = runtime.correctAnswers?.includes(value);
          const item = <span className="question-preview-answer-text"><PreviewValue manifestPath={manifestPath} value={text} alt={value} /></span>;
          if (finished) return <span key={value} className={used ? right ? "is-right" : "is-wrong" : right ? "is-missed" : "is-open"}>
            {item}
            {right ? <Check className="question-test-pick-mark" size={14} strokeWidth={3} aria-label={copy.correct} />
              : used && <X className="question-test-pick-mark" size={14} strokeWidth={3} aria-label={copy.retryAfterWrong} />}
          </span>;
          return <button key={value} type="button" disabled={phase !== "answering"} aria-pressed={used}
            className={used && !text.includes("![") ? "is-picked" : "is-open"} onClick={() => onChange(togglePickAnswer(runtime, answer, value))}>
            {item}
            {used && <Check className="question-test-pick-mark" size={14} strokeWidth={3} aria-hidden="true" />}
          </button>;
        })}
      </div>
    </div>
  </div>;
}
