import { Fragment, useState, type ReactNode } from "react";
import { Check, X } from "lucide-react";
import { answerLabelText, answerText, checkAnswer, choiceAnswerKeys, hasSeveralCorrectChoices, inputAnswerText, isOrderAnswer, localizedInputText, toggleChoiceAnswer, type MatchableQuestion } from "@tnp/getgo-logics/domain";
import type { IRuntimeInputPresentation, IRuntimeQuizQuestion } from "@tnp/getgo-logics/runtime";
import { Input } from "../../../shared/ui/Input";
import { Select } from "../../../shared/ui/Select";
import { PreviewValue } from "../../../shared/ui/QuestionPreview";
import { choiceDisplayValue } from "../domain/question-value-display";
import { OrderTestAnswer } from "./OrderTestAnswer";
import { QuestionTestPicture } from "./QuestionTestPicture";
import { answerValues } from "./question-test-payload";
import { formatAuthoringChoice, type RuntimeQuestion } from "./question-service";
import en from "../../../shared/localization/en.json";

/** "wrong" keeps the entered answer locked without showing the right one; "finished" shows the right one. */
export type QuestionTestPhase = "answering" | "wrong" | "finished";
type Copy = typeof en.questionTest;

const NUMBER = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/;

/** The answer area of a tested question. It follows the GetGo app's: ContestQuestionView in tnp-getgo-web. */
export function QuestionTestAnswer({ question, runtime, answer, phase, manifestPath, copy, group, seed = "", onChange }: {
  question: RuntimeQuestion;
  runtime: IRuntimeQuizQuestion;
  answer: string;
  phase: QuestionTestPhase;
  manifestPath: string;
  copy: Copy;
  /** Set for the labelled values of one input, inside a question with several. */
  group?: { autoFocus: boolean; correct?: boolean };
  /** Changes the order in which the items of a pick-in-order answer show. */
  seed?: string;
  onChange(answer: string): void;
}) {
  if (isOrderAnswer(runtime)) return <OrderTestAnswer runtime={runtime} answer={answer} phase={phase}
    manifestPath={manifestPath} copy={copy} seed={seed} onChange={onChange} />;
  if (runtime.answerType === "image") return <QuestionTestPicture answer={answer} correct={runtime.correctAnswer}
    finished={phase === "finished"} manifestPath={manifestPath} copy={copy} onChange={onChange} />;
  if (runtime.inputParts?.length) {
    const values = answerValues(answer);
    const update = (index: number, value: string) =>
      onChange(JSON.stringify(runtime.inputParts!.map((_, item) => item === index ? value : values[item] ?? "")));
    // Lists that follow each other with the same hint show it once, under the last one.
    const hint = (part?: AnswerField) => part?.answerType === "multiple_answer" && !part.fields ? listHint(part, copy) : undefined;
    // Labels get a column of their own when no part has its own question text.
    const labelsOnly = runtime.inputParts.every(part => !part.questionEn?.trim() && !part.questionVn?.trim() && (part.labelEn || part.labelVn));
    // Several sets of values are right: the verifier marks all inputs together, and the stored values are one sample.
    const together = group ? group.correct : runtime.verify && phase === "finished" ? checkAnswer(runtime, answer).correct : undefined;
    const partText = (part: NonNullable<typeof runtime.inputParts>[number], index: number) => [
      part.fields ? `${localizedInputText(part.labelEn, part.labelVn, "both") || `${String.fromCharCode(97 + index)})`}`.replace(/([\p{L}\p{N}])$/u, "$1:") : part.label ? answerLabelText(part.label) : localizedInputText(part.labelEn, part.labelVn, "both") || `${String.fromCharCode(97 + index)})`,
      part.fields ? answerText(undefined, part.fields.map(field => ({ label: field.label, value: field.correctAnswer }))) : part.answerType === "multiple_answer" ? answerValues(part.correctAnswer).join(", ") : inputAnswerText(part.correctAnswer, part.options, "both"),
    ].join(" ");
    return <><div className={`question-test-parts${runtime.inputParts[0].label ? " is-labelled" : labelsOnly ? " is-label-column" : ""}`}>{runtime.inputParts.map((part, index) => {
      const texts = [part.questionEn, part.questionVn].map(text => text?.replace(/^\s*(?:[a-z]|\d+)[.)]\s*/i, "").trim()).filter(Boolean);
      return <section key={part.id}>
        {(part.label || texts.length || !(part.labelEn || part.labelVn)) ? <b>{answerLabelText(part.label ?? String.fromCharCode(97 + index))}</b> : null}
        <div>
          {texts.map((text, line) => <div key={line} className={line ? "question-preview-translation" : undefined}>
            <PreviewValue manifestPath={manifestPath} value={text} alt="" />
          </div>)}
          {part.fields ? <div className="question-test-field">
            {(part.labelEn || part.labelVn) && <span className="question-test-label question-preview-answer-text">
              <PreviewValue manifestPath={manifestPath} value={localizedInputText(part.labelEn, part.labelVn, "both")} alt="" /></span>}
            <div className="question-test-input is-group">
              <QuestionTestAnswer question={question} runtime={{ ...runtime, inputParts: part.fields }} answer={values[index] ?? ""} phase={phase}
                manifestPath={manifestPath} copy={copy} group={{ autoFocus: index === 0, correct: together }} onChange={value => update(index, value)} />
            </div>
          </div> : <TypedAnswer field={part} manifestPath={manifestPath} answer={values[index] ?? ""} phase={phase} copy={copy}
            autoFocus={index === 0 && (group?.autoFocus ?? true)} correct={together}
            hideHint={hint(part) === hint(runtime.inputParts![index + 1])}
            onChange={value => update(index, value)} />}
        </div>
      </section>;
    })}</div>
    {together === false && !group && <div className="question-test-result"><div className="is-right"><span>{copy.sampleAnswer} {runtime.inputParts.map(partText).join("; ")}</span><Check size={18} /></div></div>}</>;
  }
  const several = hasSeveralCorrectChoices(runtime);
  if (runtime.choices?.length) return <div className="question-test-choices" role={several ? "group" : "radiogroup"}>
    {several && phase !== "finished" && <small>{copy.severalChoicesHint}</small>}
    {Object.entries(question.answer.choices ?? {}).map(([label, value]) => {
      const other = label === question.answer.otherChoiceKey;
      const shown = choiceDisplayValue(other ? value : formatAuthoringChoice(question.answer, value), other ? undefined : question.answer.unit);
      const selected = choiceAnswerKeys(answer).includes(label);
      const correct = choiceAnswerKeys(runtime.correctAnswer).includes(label);
      const right = phase === "finished" && correct;
      // Before giving up, every picked option looks the same, so a part of the answer is not given away.
      const wrong = selected && (phase === "wrong" || (phase === "finished" && !correct));
      return <button key={label} type="button" role={several ? "checkbox" : "radio"} aria-checked={selected} disabled={phase !== "answering"}
        className={right ? "is-right" : wrong ? "is-wrong" : selected ? "is-selected" : undefined}
        onClick={() => onChange(toggleChoiceAnswer(runtime, answer, label))}>
        <b>{label}</b>
        <span><PreviewValue manifestPath={manifestPath} value={shown.value} alt={label} />{shown.trailingUnit ? ` ${shown.trailingUnit}` : ""}</span>
        {wrong ? <X size={20} strokeWidth={3} /> : right || selected ? <Check size={20} strokeWidth={3} /> : null}
      </button>;
    })}
  </div>;
  return <TypedAnswer field={runtime} manifestPath={manifestPath} answer={answer} phase={phase} copy={copy} autoFocus onChange={onChange} />;
}

type AnswerField = MatchableQuestion & IRuntimeInputPresentation & { separator?: string; unit?: string; fields?: unknown };

function TypedAnswer({ field, manifestPath, answer, phase, copy, autoFocus, hideHint = false, correct, onChange }: {
  field: AnswerField;
  manifestPath: string;
  answer: string;
  phase: QuestionTestPhase;
  copy: Copy;
  autoFocus: boolean;
  hideHint?: boolean;
  /** Set when all inputs are marked together; the right answer is then shown once below them. */
  correct?: boolean;
  onChange(answer: string): void;
}) {
  const list = field.answerType === "multiple_answer";
  const inline = (value: string) => <span className="question-preview-answer-text"><PreviewValue manifestPath={manifestPath} value={value} alt="" /></span>;
  const label = localizedInputText(field.labelEn, field.labelVn, "both");
  const unit = localizedInputText(field.unit, field.unitVn, "both");
  const options = field.inputType === "dropdown" && field.options?.length ? field.options : undefined;
  const right = phase === "finished" && (correct ?? checkAnswer(field, answer).correct);
  const text = (value: string | undefined): ReactNode => list ? answerValues(value).join(field.separator?.trim() ? ` ${field.separator.trim()} ` : ", ")
    : options ? inline(inputAnswerText(value ?? "", options, "both")) : value;
  return <div className="question-test-field">
    {label && <span className="question-test-label">{inline(label)}</span>}
    <div className={`question-test-input${phase === "wrong" ? " is-wrong" : ""}`}>
      {phase === "finished" ? <div className="question-test-result" role="status">
        {answer && <div className={right ? "is-right" : "is-wrong"} aria-label={copy.yourAnswer}><span>{text(answer)}</span>{right ? <Check size={18} /> : <X size={18} />}</div>}
        {!right && correct === undefined && <div className="is-right"><span>{copy.correctAnswer} {text(field.correctAnswer)}</span><Check size={18} /></div>}
      </div>
      : list ? <ListAnswer field={field} answer={answer} phase={phase} copy={copy} autoFocus={autoFocus} onChange={onChange} />
      : options ? <Select value={answer} disabled={phase === "wrong"} placeholder={copy.answerPlaceholder} onValueChange={onChange}
        options={options.map(option => ({ value: option.value, label: inline(inputAnswerText(option.value, options, "both")) }))} />
      : <Input type={field.inputType === "date" || field.inputType === "time" ? field.inputType : "text"} inputMode={field.inputType === "number" ? "decimal" : undefined}
        value={answer} disabled={phase === "wrong"} autoFocus={autoFocus} autoComplete="off" spellCheck={false}
        placeholder={field.inputType === "number" ? "0" : copy.answerPlaceholder} aria-label={copy.answerPlaceholder}
        onChange={event => {
          const value = event.target.value;
          if (field.inputType !== "number" || /^[-+]?\d*\.?\d*$/.test(value)) onChange(value);
        }} />}
      {unit && inline(unit)}
    </div>
    {list && !hideHint && phase !== "finished" && <small>{listHint(field, copy)}</small>}
  </div>;
}

/** A value of the answer may hold spaces, such as a sum or two words; then only a comma, semicolon, Tab or Enter separates. */
const hasSpacedValues = (field: AnswerField) => answerValues(field.correctAnswer).some(value => /\s/u.test(value));
const listHint = (field: AnswerField, copy: Copy) =>
  `${field.orderRequired ? `${copy.listOrder} ` : ""}${hasSpacedValues(field) ? copy.listSpacedHint : copy.listHint}`;

/** Several values as chips. As in the GetGo app: a separator adds one, a repeated value or a non-number is dropped. */
function ListAnswer({ field, answer, phase, copy, autoFocus, onChange }: {
  field: AnswerField; answer: string; phase: QuestionTestPhase; copy: Copy; autoFocus: boolean; onChange(answer: string): void;
}) {
  const [tags, setTags] = useState(() => answerValues(answer));
  const [draft, setDraft] = useState("");
  const separators = hasSpacedValues(field) ? /[,;\t\n]+/u : /[,;\s]+/u;
  const withText = (text: string) => text.split(separators).map(value => value.trim()).reduce((next, value) =>
    !value || next.includes(value) || (field.inputType !== "text" && !NUMBER.test(value)) ? next : [...next, value], tags);
  // The value still being typed counts, so the answer can be submitted without a last separator.
  const update = (nextTags: string[], nextDraft: string, submitted: string[]) => {
    setTags(nextTags);
    setDraft(nextDraft);
    onChange(submitted.length ? JSON.stringify(submitted) : "");
  };
  const add = (text: string) => { const next = withText(text); update(next, "", next); };
  return <label className={`question-test-list${phase === "wrong" ? " is-wrong" : ""}`}>
      {tags.map((tag, index) => <Fragment key={tag}>
        {index > 0 && field.separator?.trim() && <i aria-hidden="true">{field.separator}</i>}
        <span>{tag}<button type="button" disabled={phase === "wrong"} aria-label={`${copy.removeAnswer} ${tag}`}
          onClick={() => { const next = tags.filter(item => item !== tag); update(next, draft, next); }}><X size={14} /></button></span>
      </Fragment>)}
      {/* As wide as its text, so an empty input after the values does not take a line of its own. */}
      <input style={{ minWidth: `min(100%, ${draft.length + 2}ch)` }} value={draft} disabled={phase === "wrong"} autoFocus={autoFocus} autoComplete="off"
        aria-label={copy.listPlaceholder} aria-description={listHint(field, copy)} placeholder={tags.length ? "" : copy.listPlaceholder}
        onChange={event => separators.test(event.target.value) ? add(event.target.value) : update(tags, event.target.value, withText(event.target.value))}
        onKeyDown={event => {
          if ((event.key === "Enter" || (event.key === "Tab" && !event.shiftKey)) && draft) { event.preventDefault(); add(draft); }
          else if (event.key === "Backspace" && !draft && tags.length) { const next = tags.slice(0, -1); update(next, "", next); }
        }}
        onBlur={() => { if (draft) add(draft); }} />
    </label>;
}
