import { Fragment, useContext, useState, type ReactNode } from "react";
import { Check, X } from "lucide-react";
import { answerLabelText, checkAnswer, choiceAnswerKeys, hasSeveralCorrectChoices, inputPartsForAnswer, isOrderAnswer, isPickAnswer, localizedInputText, numberAnswerExample, timeAnswerText, toggleChoiceAnswer, type MatchableQuestion } from "@tnp/getgo-logics/domain";
import { choicePictureSizesKnown, isPictureChoice, type IRuntimeInputPresentation, type IRuntimeQuizQuestion } from "@tnp/getgo-logics/runtime";
import { Input } from "../../../shared/ui/Input";
import { Select } from "../../../shared/ui/Select";
import { PreviewValue } from "../../../shared/ui/QuestionPreview";
import { parseImageAssetReference } from "../../../shared/domain/image-asset-reference";
import { choiceDisplayValue, secondChoiceText, vietnameseChoiceText } from "../domain/question-value-display";
import { OrderTestAnswer } from "./OrderTestAnswer";
import { PickTestAnswer } from "./PickTestAnswer";
import { TestChoiceGrid } from "./TestChoiceGrid";
import { TimeAnswer } from "./TimeAnswer";
import { QuestionTestPicture } from "./QuestionTestPicture";
import { LocalizedTestOption, LocalizedTestText, QuestionTestLanguageContext } from "./question-test-language";
import { QuestionTestPhoneContext } from "./question-test-size";
import { answerValues } from "./question-test-payload";
import { formatAuthoringChoice, type RuntimeQuestion } from "./question-service";
import en from "../../../shared/localization/en.json";

/** "wrong" keeps the entered answer locked without showing the right one; "finished" shows the right one. */
export type QuestionTestPhase = "answering" | "wrong" | "finished";
type Copy = typeof en.questionTest;

const hasImageSize = (reference: string) => {
  const size = parseImageAssetReference(reference);
  return Boolean(size?.width && size.height);
};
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
  group?: { autoFocus: boolean };
  /** Changes the order in which the items of a pick-in-order answer show. */
  seed?: string;
  onChange(answer: string): void;
}) {
  const phone = useContext(QuestionTestPhoneContext);
  const language = useContext(QuestionTestLanguageContext);
  if (isPickAnswer(runtime)) return <PickTestAnswer runtime={runtime} answer={answer} phase={phase}
    manifestPath={manifestPath} copy={copy} onChange={onChange} />;
  if (isOrderAnswer(runtime)) return <OrderTestAnswer runtime={runtime} answer={answer} phase={phase}
    manifestPath={manifestPath} copy={copy} seed={seed} onChange={onChange} />;
  if (runtime.answerType === "image") return <QuestionTestPicture answer={answer} correct={runtime.correctAnswer}
    finished={phase === "finished"} manifestPath={manifestPath} copy={copy} onChange={onChange} />;
  if (runtime.inputParts?.length) {
    const values = answerValues(answer);
    // Where several sets of values are right, each input shows its part of the closest one.
    const parts = phase === "finished" && !group ? inputPartsForAnswer(runtime, answer) : runtime.inputParts;
    const update = (index: number, value: string) =>
      onChange(JSON.stringify(runtime.inputParts!.map((_, item) => item === index ? value : values[item] ?? "")));
    // Lists that follow each other with the same hint show it once, under the last one.
    const hint = (part?: AnswerField) => part?.answerType === "multiple_answer" && !part.fields ? listHint(part, copy) : undefined;
    // Labels get a column of their own when no part has its own question text.
    const labelsOnly = runtime.inputParts.every(part => !part.questionEn?.trim() && !part.questionVn?.trim() && (part.labelEn || part.labelVn));
    const labelled = Boolean(runtime.inputParts[0].label);
    const compact = labelled || (labelsOnly && areCompactParts(runtime.inputParts));
    return <div className={`question-test-parts${compact ? ` is-compact${runtime.inputParts.length === 4 ? " is-pairs" : ""}` : labelsOnly ? " is-label-column" : ""}`}>{parts.map((part, index) => {
      const [textEn, textVn] = [part.questionEn, part.questionVn].map(text => text?.replace(/^\s*(?:[a-z]|\d+)[.)]\s*/i, "").trim());
      const texts = (language === "both" ? [textEn, textVn] : [language === "vi" ? textVn || textEn : textEn || textVn]).filter(Boolean);
      return <section key={part.id}>
        {(part.label || texts.length || !(part.labelEn || part.labelVn)) ? <b>{labelled ? labelAboveInput(answerLabelText(part.label ?? "")) : answerLabelText(part.label ?? String.fromCharCode(97 + index))}</b> : null}
        <div>
          {texts.map((text, line) => <div key={line} className={line ? "question-preview-translation" : undefined}>
            <PreviewValue manifestPath={manifestPath} value={text} alt="" />
          </div>)}
          {part.fields ? <div className="question-test-field">
            {(part.labelEn || part.labelVn) && <span className="question-test-label">
              <LocalizedTestText manifestPath={manifestPath} en={part.labelEn} vi={part.labelVn} /></span>}
            <div className="question-test-input is-group">
              <QuestionTestAnswer question={question} runtime={{ ...runtime, inputParts: part.fields }} answer={values[index] ?? ""} phase={phase}
                manifestPath={manifestPath} copy={copy} group={{ autoFocus: index === 0 }} onChange={value => update(index, value)} />
            </div>
          </div> : <TypedAnswer field={part} manifestPath={manifestPath} answer={values[index] ?? ""} phase={phase} copy={copy} labelAbove={compact}
            autoFocus={index === 0 && (group?.autoFocus ?? true)}
            hideHint={hint(part) === hint(runtime.inputParts![index + 1])}
            onChange={value => update(index, value)} />}
        </div>
      </section>;
    })}</div>;
  }
  const several = hasSeveralCorrectChoices(runtime);
  if (runtime.choices?.length) return <TestChoiceGrid key={JSON.stringify([phone, language, runtime.choices])} several={several}
    stacked={!choicePictureSizesKnown(runtime.choices, hasImageSize)}>
    {({ sideBySide, pictureScale }) => Object.entries(question.answer.choices ?? {}).map(([label, value]) => {
      const other = label === question.answer.otherChoiceKey;
      const onlyVietnamese = language === "vi" ? vietnameseChoiceText(question.answer, label) : undefined;
      const shown = onlyVietnamese ? { value: onlyVietnamese } : choiceDisplayValue(other ? value : formatAuthoringChoice(question.answer, value), other ? undefined : question.answer.unit);
      const vietnamese = language === "both" ? secondChoiceText(question.answer, label) : undefined;
      const picture = runtime.choices!.some(choice => choice.id === label && isPictureChoice(choice));
      const selected = choiceAnswerKeys(answer).includes(label);
      const correct = choiceAnswerKeys(runtime.correctAnswer).includes(label);
      const right = phase === "finished" && correct;
      // Before giving up, every picked option looks the same, so a part of the answer is not given away.
      const wrong = selected && (phase === "wrong" || (phase === "finished" && !correct));
      // Always there, so an option keeps its width when it is picked. Beside others, a picture has it under the letter.
      const mark = <i aria-hidden="true">{wrong ? <X size={20} strokeWidth={3} /> : right || selected ? <Check size={20} strokeWidth={3} /> : null}</i>;
      const under = sideBySide && picture;
      return <button key={label} type="button" data-choice={label} role={several ? "checkbox" : "radio"} aria-checked={selected} disabled={phase !== "answering"}
        className={right ? "is-right" : wrong ? "is-wrong" : selected ? "is-selected" : undefined}
        onClick={() => onChange(toggleChoiceAnswer(runtime, answer, label))}>
        {under ? <span className="question-test-choice-letter"><b>{label}</b>{mark}</span> : <b>{label}</b>}
        <span data-choice-content={picture ? "picture" : "text"} style={picture && pictureScale < 1 ? { zoom: pictureScale } : undefined}>
          <PreviewValue manifestPath={manifestPath} value={shown.value} alt={label} />{shown.trailingUnit ? ` ${shown.trailingUnit}` : ""}
          {vietnamese && <div className="question-preview-translation"><PreviewValue manifestPath={manifestPath} value={vietnamese} alt={label} /></div>}</span>
        {!under && mark}
      </button>;
    })}
  </TestChoiceGrid>;
  return <TypedAnswer field={runtime} manifestPath={manifestPath} answer={answer} phase={phase} copy={copy} autoFocus hideHint onChange={onChange} />;
}

/** Single numbers with short labels, such as "AB =", stand side by side. GetGo Web has the same rule. */
function areCompactParts(parts: NonNullable<IRuntimeQuizQuestion["inputParts"]>) {
  const length = (en?: string, vi?: string) => Math.max(...[en, vi].map(text => (text ?? "").replace(/\$/g, "").trim().length));
  return parts.length > 1 && parts.every(part => {
    const label = length(part.labelEn, part.labelVn);
    return label > 0 && label <= 20 && length(part.unit, part.unitVn) <= 4
      && part.inputType === "number" && part.answerType !== "multiple_answer" && !part.fields && !part.solutionRequired;
  });
}

/** Above a box the "=" of "AB =" and the ":" of "First box:" have nothing to point at, so they are left out on screen only. */
const labelAboveInput = (label = "") => label.replace(/\s*[=:]\s*(\$?)\s*$/, "$1").replace(/^\$+$/, "") || label;

type AnswerField = MatchableQuestion & IRuntimeInputPresentation & { separator?: string; unit?: string; fields?: unknown };

function TypedAnswer({ field, manifestPath, answer, phase, copy, autoFocus, hideHint = false, labelAbove = false, onChange }: {
  field: AnswerField;
  manifestPath: string;
  answer: string;
  phase: QuestionTestPhase;
  copy: Copy;
  autoFocus: boolean;
  hideHint?: boolean;
  labelAbove?: boolean;
  onChange(answer: string): void;
}) {
  const phone = useContext(QuestionTestPhoneContext);
  const language = useContext(QuestionTestLanguageContext);
  const list = field.answerType === "multiple_answer";
  const inline = (value: string) => <span className="question-preview-answer-text"><PreviewValue manifestPath={manifestPath} value={value} alt="" /></span>;
  const [labelEn, labelVn] = labelAbove ? [labelAboveInput(field.labelEn), labelAboveInput(field.labelVn)] : [field.labelEn, field.labelVn];
  const unit = localizedInputText(field.unit, field.unitVn, language);
  const options = field.inputType === "dropdown" && field.options?.length ? field.options : undefined;
  const right = phase === "finished" && checkAnswer(field, answer).correct;
  const text = (value: string | undefined): ReactNode => list ? answerValues(value).join(field.separator?.trim() ? ` ${field.separator.trim()} ` : ", ")
    : options ? <LocalizedTestOption value={value ?? ""} options={options} manifestPath={manifestPath} /> : timeAnswerText(value ?? "", field.timeFormat);
  return <div className="question-test-field">
    {(labelEn || labelVn) && <span className="question-test-label"><LocalizedTestText manifestPath={manifestPath} en={labelEn} vi={labelVn} /></span>}
    <div className={`question-test-input${phase === "wrong" ? " is-wrong" : ""}`}>
      {phase === "finished" ? <div className={`question-test-result${field.inputType === "time" ? " is-time" : ""}`} role="status">
        {answer && <div className={right ? "is-right" : "is-wrong"} aria-label={copy.yourAnswer}><span>{text(answer)}</span>{right ? <Check size={18} /> : <X size={18} />}</div>}
        {!right && <div className="is-right"><span>{copy.correctAnswer} {(field.acceptedAnswers ?? [field.correctAnswer]).map((value, index) => <Fragment key={index}>{index > 0 && ` ${copy.or} `}{text(value)}</Fragment>)}</span><Check size={18} /></div>}
      </div>
      : list ? <ListAnswer field={field} answer={answer} phase={phase} copy={copy} autoFocus={autoFocus} onChange={onChange} />
      : options ? <Select value={answer} disabled={phase === "wrong"} placeholder={copy.answerPlaceholder} onValueChange={onChange}
        options={options.map(option => ({ value: option.value, label: <LocalizedTestOption value={option.value} options={options} manifestPath={manifestPath} /> }))} />
      : field.inputType === "time" ? <TimeAnswer value={answer} timeFormat={field.timeFormat} disabled={phase === "wrong"} autoFocus={autoFocus}
        copy={copy} onChange={onChange} />
      : <Input type={field.inputType === "date" ? "date" : "text"} inputMode={field.inputType === "number" ? "decimal" : undefined}
        value={answer} disabled={phase === "wrong"} autoFocus={autoFocus} autoComplete="off" spellCheck={false}
        placeholder={field.inputType === "number" ? `${copy.example} ${numberAnswerExample(field.acceptedAnswers ?? [field.correctAnswer ?? ""], false)}` : copy.answerPlaceholder} aria-label={copy.answerPlaceholder}
        onChange={event => {
          const value = event.target.value;
          if (field.inputType !== "number" || /^[-+]?\d*[.,]?\d*$/.test(value)) onChange(value);
        }} />}
      {/* As in the GetGo app: the number keypad of an iPhone has no minus key. */}
      {phone && field.inputType === "number" && !list && !options && phase !== "finished" && <button type="button" className="question-test-sign" aria-label={copy.changeSign}
        disabled={phase === "wrong"} onMouseDown={event => event.preventDefault()}
        onClick={() => onChange(answer.startsWith("-") ? answer.slice(1) : `-${answer.replace(/^\+/, "")}`)}>+/−</button>}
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
  // Only an ordered answer such as 1, 2, 2 holds a value twice; elsewhere a repeated value is a slip.
  const correct = answerValues(field.correctAnswer);
  const repeats = field.orderRequired === true && new Set(correct).size < correct.length;
  const withText = (text: string) => text.split(separators).map(value => value.trim()).reduce((next, value) =>
    !value || (!repeats && next.includes(value)) || (field.inputType !== "text" && !NUMBER.test(value)) ? next : [...next, value], tags);
  // The value still being typed counts, so the answer can be submitted without a last separator.
  const update = (nextTags: string[], nextDraft: string, submitted: string[]) => {
    setTags(nextTags);
    setDraft(nextDraft);
    onChange(submitted.length ? JSON.stringify(submitted) : "");
  };
  const add = (text: string) => { const next = withText(text); update(next, "", next); };
  return <label className={`question-test-list${phase === "wrong" ? " is-wrong" : ""}`}>
      {tags.map((tag, index) => <Fragment key={`${tag}-${index}`}>
        {index > 0 && field.separator?.trim() && <i aria-hidden="true">{field.separator}</i>}
        <span>{tag}<button type="button" disabled={phase === "wrong"} aria-label={`${copy.removeAnswer} ${tag}`}
          onClick={() => { const next = tags.filter((_, item) => item !== index); update(next, draft, next); }}><X size={14} /></button></span>
      </Fragment>)}
      {/* As wide as its text, so an empty input after the values does not take a line of its own. */}
      <input style={{ minWidth: `min(100%, ${draft.length + 2}ch)` }} value={draft} disabled={phase === "wrong"} autoFocus={autoFocus} autoComplete="off"
        aria-label={copy.answerPlaceholder} aria-description={listHint(field, copy)} placeholder={tags.length ? "" : `${copy.example} ${field.inputType === "text" ? copy.exampleWords : numberAnswerExample(correct, true)}`}
        onChange={event => {
          // A list of numbers takes no letters, as a single number input does.
          const text = field.inputType === "text" ? event.target.value : event.target.value.replace(/[^-+\d.,;\s]/gu, "");
          if (separators.test(text)) add(text); else update(tags, text, withText(text));
        }}
        onKeyDown={event => {
          if ((event.key === "Enter" || (event.key === "Tab" && !event.shiftKey)) && draft) { event.preventDefault(); add(draft); }
          else if (event.key === "Backspace" && !draft && tags.length) { const next = tags.slice(0, -1); update(next, "", next); }
        }}
        onBlur={() => { if (draft) add(draft); }} />
    </label>;
}
