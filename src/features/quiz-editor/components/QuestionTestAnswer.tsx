import { Fragment, useId, useState, type ReactNode } from "react";
import { Check, X } from "lucide-react";
import { checkAnswer, type MatchableQuestion } from "@tnp/getgo-logics/domain";
import type { IRuntimeQuizQuestion } from "@tnp/getgo-logics/runtime";
import { Input } from "../../../shared/ui/Input";
import { PreviewValue } from "../../../shared/ui/QuestionPreview";
import { choiceDisplayValue } from "../domain/question-value-display";
import { answerValues } from "./question-test-payload";
import { formatAuthoringChoice, type RuntimeQuestion } from "./question-service";
import en from "../../../shared/localization/en.json";

/** "wrong" keeps the entered answer locked without showing the right one; "finished" shows the right one. */
export type QuestionTestPhase = "answering" | "wrong" | "finished";
type Copy = typeof en.questionTest;

const NUMBER = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/;

/** The answer area of a tested question. It follows the GetGo app's: ContestQuestionView in tnp-getgo-web. */
export function QuestionTestAnswer({ question, runtime, answer, phase, manifestPath, copy, onChange }: {
  question: RuntimeQuestion;
  runtime: IRuntimeQuizQuestion;
  answer: string;
  phase: QuestionTestPhase;
  manifestPath: string;
  copy: Copy;
  onChange(answer: string): void;
}) {
  if (runtime.inputParts?.length) {
    const values = answerValues(answer);
    return <div className="question-test-parts">{runtime.inputParts.map((part, index) => {
      const texts = [part.questionEn, part.questionVn].map(text => text?.replace(/^\s*(?:[a-z]|\d+)[.)]\s*/i, "").trim()).filter(Boolean);
      return <section key={part.id}>
        <b>{String.fromCharCode(97 + index)})</b>
        <div>
          {texts.map((text, line) => <div key={line} className={line ? "question-preview-translation" : undefined}>
            <PreviewValue manifestPath={manifestPath} value={text} alt="" />
          </div>)}
          <TypedAnswer field={part} answer={values[index] ?? ""} phase={phase} copy={copy} autoFocus={index === 0}
            onChange={value => onChange(JSON.stringify(runtime.inputParts!.map((_, item) => item === index ? value : values[item] ?? "")))} />
        </div>
      </section>;
    })}</div>;
  }
  if (runtime.choices?.length) return <div className="question-test-choices" role="radiogroup">
    {Object.entries(question.answer.choices ?? {}).map(([label, value]) => {
      const other = label === question.answer.otherChoiceKey;
      const shown = choiceDisplayValue(other ? value : formatAuthoringChoice(question.answer, value), other ? undefined : question.answer.unit);
      const selected = answer === label;
      const right = phase === "finished" && runtime.correctAnswer === label;
      const wrong = phase !== "answering" && selected && runtime.correctAnswer !== label;
      return <button key={label} type="button" role="radio" aria-checked={selected} disabled={phase !== "answering"}
        className={right ? "is-right" : wrong ? "is-wrong" : selected ? "is-selected" : undefined}
        onClick={() => onChange(selected ? "" : label)}>
        <b>{label}</b>
        <span><PreviewValue manifestPath={manifestPath} value={shown.value} alt={label} />{shown.trailingUnit ? ` ${shown.trailingUnit}` : ""}</span>
        {wrong ? <X size={20} strokeWidth={3} /> : right || selected ? <Check size={20} strokeWidth={3} /> : null}
      </button>;
    })}
  </div>;
  return <TypedAnswer field={runtime} answer={answer} phase={phase} copy={copy} autoFocus onChange={onChange} />;
}

type AnswerField = MatchableQuestion & { separator?: string; unit?: string };

function TypedAnswer({ field, answer, phase, copy, autoFocus, onChange }: {
  field: AnswerField;
  answer: string;
  phase: QuestionTestPhase;
  copy: Copy;
  autoFocus: boolean;
  onChange(answer: string): void;
}) {
  const list = field.answerType === "multiple_answer";
  if (phase === "finished") {
    const right = checkAnswer(field, answer).correct;
    const text = (value: string | undefined): ReactNode => list ? answerValues(value).join(field.separator?.trim() ? `${field.separator} ` : " ") : `${value ?? ""}${field.unit ? ` ${field.unit}` : ""}`;
    return <div className="question-test-result">
      {answer && <p className={right ? "is-right" : "is-wrong"}>{copy.yourAnswer} {text(answer)}{right ? <Check size={16} /> : <X size={16} />}</p>}
      {!right && <p className="is-right">{copy.correctAnswer} {text(field.correctAnswer)}<Check size={16} /></p>}
    </div>;
  }
  if (list) return <ListAnswer field={field} answer={answer} phase={phase} copy={copy} autoFocus={autoFocus} onChange={onChange} />;
  return <div className={`question-test-input${phase === "wrong" ? " is-wrong" : ""}`}>
    <Input type={field.inputType === "date" ? "date" : "text"} inputMode={field.inputType === "number" ? "decimal" : undefined}
      value={answer} disabled={phase === "wrong"} autoFocus={autoFocus} autoComplete="off" spellCheck={false}
      placeholder={field.inputType === "number" ? "0" : copy.answerPlaceholder} aria-label={copy.answerPlaceholder}
      onChange={event => {
        const value = event.target.value;
        if (field.inputType !== "number" || /^[-+]?\d*\.?\d*$/.test(value)) onChange(value);
      }} />
    {field.unit && <span>{field.unit}</span>}
  </div>;
}

/** Several values as chips. As in the GetGo app: a separator adds one, a repeated value or a non-number is dropped. */
function ListAnswer({ field, answer, phase, copy, autoFocus, onChange }: {
  field: AnswerField; answer: string; phase: QuestionTestPhase; copy: Copy; autoFocus: boolean; onChange(answer: string): void;
}) {
  const hintId = useId();
  const [tags, setTags] = useState(() => answerValues(answer));
  const [draft, setDraft] = useState("");
  const withText = (text: string) => text.split(/[,;\s]+/u).reduce((next, value) =>
    !value || next.includes(value) || (field.inputType !== "text" && !NUMBER.test(value)) ? next : [...next, value], tags);
  // The value still being typed counts, so the answer can be submitted without a last separator.
  const update = (nextTags: string[], nextDraft: string, submitted: string[]) => {
    setTags(nextTags);
    setDraft(nextDraft);
    onChange(submitted.length ? JSON.stringify(submitted) : "");
  };
  const add = (text: string) => { const next = withText(text); update(next, "", next); };
  return <div>
    <label className={`question-test-list${phase === "wrong" ? " is-wrong" : ""}`}>
      {tags.map((tag, index) => <Fragment key={tag}>
        {index > 0 && field.separator?.trim() && <i aria-hidden="true">{field.separator}</i>}
        <span>{tag}<button type="button" disabled={phase === "wrong"} aria-label={`${copy.removeAnswer} ${tag}`}
          onClick={() => { const next = tags.filter(item => item !== tag); update(next, draft, next); }}><X size={14} /></button></span>
      </Fragment>)}
      <input value={draft} disabled={phase === "wrong"} autoFocus={autoFocus} autoComplete="off" aria-describedby={hintId}
        aria-label={copy.listPlaceholder} placeholder={tags.length ? "" : copy.listPlaceholder}
        onChange={event => /[,;\s]/u.test(event.target.value) ? add(event.target.value) : update(tags, event.target.value, withText(event.target.value))}
        onKeyDown={event => {
          if (event.key === "Enter" && draft) { event.preventDefault(); add(draft); }
          else if (event.key === "Backspace" && !draft && tags.length) { const next = tags.slice(0, -1); update(next, "", next); }
        }}
        onBlur={() => { if (draft) add(draft); }} />
    </label>
    <small id={hintId}>{field.orderRequired ? `${copy.listOrder} ` : ""}{copy.listHint}</small>
  </div>;
}
