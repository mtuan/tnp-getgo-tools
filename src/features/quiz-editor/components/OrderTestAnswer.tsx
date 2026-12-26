import { Check, RotateCcw, X } from "lucide-react";
import { checkAnswer, inputAnswerText, orderAnswerValues, shuffledOrderOptions, toggleOrderAnswer } from "@tnp/getgo-logics/domain";
import type { IRuntimeQuizQuestion } from "@tnp/getgo-logics/runtime";
import { Button } from "../../../shared/ui/Button";
import { PreviewValue } from "../../../shared/ui/QuestionPreview";
import type { QuestionTestPhase } from "./QuestionTestAnswer";
import en from "../../../shared/localization/en.json";

/** Picking items in order. It follows the GetGo app's OrderAnswerView in tnp-getgo-web. */
export function OrderTestAnswer({ runtime, answer, phase, manifestPath, copy, seed, onChange }: {
  runtime: IRuntimeQuizQuestion;
  answer: string;
  phase: QuestionTestPhase;
  manifestPath: string;
  copy: typeof en.questionTest;
  /** Another seed shows the items in another order. */
  seed: string;
  onChange(answer: string): void;
}) {
  const picked = orderAnswerValues(answer);
  const item = (value: string) => <span className="question-preview-answer-text">
    <PreviewValue manifestPath={manifestPath} value={inputAnswerText(value, runtime.options, "both")} alt={value} />
  </span>;
  // A picture is not readable on the item's colour, so it sits on white.
  const look = (value: string) => inputAnswerText(value, runtime.options, "both").includes("![") ? "is-picture" : undefined;
  const items = shuffledOrderOptions(runtime, seed);
  const finished = phase === "finished";
  const right = finished && checkAnswer(runtime, answer).correct;
  const locked = phase !== "answering";
  const toggle = (value: string) => onChange(toggleOrderAnswer(answer, value));
  const chips = (values: string[], state?: string) => values.map(value => <span key={value} className={state}>{item(value)}</span>);
  // One layout for both states, so nothing moves when the test finishes. The hidden hint and items keep their height.
  return <div className="question-test-order" role={finished ? "status" : undefined}>
    <div className="question-test-order-part">
      <div className="question-test-order-stack is-text">
        <small aria-hidden={finished || undefined} className={finished ? "is-hidden" : undefined}>{copy.orderHint}</small>
        {finished && <small>{copy.correctOrder}</small>}
      </div>
      {finished ? <div className="question-test-order-stack">
        <div className="question-test-order-row is-hidden" aria-hidden="true">{chips(items.map(({ value }) => value))}</div>
        <div className="question-test-order-row">{chips(runtime.correctAnswers ?? [], "is-right")}</div>
      </div> : <div className="question-test-order-row" role="group" aria-label={copy.orderHint}>
        {items.map(({ value }) => {
          const used = picked.includes(value);
          // Not `disabled` when used, so the keyboard focus stays on the item.
          return <button key={value} type="button" disabled={locked} aria-disabled={used || undefined} className={used ? "is-used" : look(value)}
            onClick={() => { if (!used) toggle(value); }}>{item(value)}</button>;
        })}
      </div>}
    </div>
    <div className="question-test-order-part">
      <div className="question-test-order-head">
        <small>{copy.yourOrder}{finished && picked.length > 0 && (right ? <Check size={18} /> : <X size={18} />)}</small>
        {!finished && <Button variant="text" icon={<RotateCcw size={16} />} disabled={locked || !picked.length} onClick={() => onChange("")}>{copy.startOrderAgain}</Button>}
      </div>
      {finished ? <div className="question-test-order-row">{chips(picked, right ? "is-right" : "is-wrong")}</div>
        : <div className="question-test-order-row" role="group" aria-label={copy.yourOrder} aria-live="polite">
          {picked.map(value => <button key={value} type="button" disabled={locked} className={locked ? "is-wrong" : look(value)}
            onClick={() => toggle(value)}>{item(value)}</button>)}
        </div>}
    </div>
  </div>;
}
