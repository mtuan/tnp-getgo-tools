import { AnswerHeading } from "../../../shared/ui/QuestionPreview";
import { useState } from "react";
import { Images, Plus, Trash2 } from "lucide-react";
import { answerPrompt, isItemAnswer, type QuizInputType } from "@tnp/getgo-logics/domain";
import { Button } from "../../../shared/ui/Button";
import { DialogFrame } from "../../../shared/ui/DialogFrame";
import { EditTable } from "../../../shared/ui/EditTable";
import { Form, type FormField, type FormSchema } from "../../../shared/ui/Form";
import { InlineInsertHeaderAction } from "../../../shared/ui/InlineInsertHeaderAction";
import { InlineMarkdownField, PreviewValue, type InlineImageEditor } from "../../../shared/ui/QuestionPreview";
import {
  answerFromDraft, canWriteAnswer, draftProblem, emptyInput, inputProblem, openedAnswerDraft, orderProblem, switchedAnswerDraft, withInputType,
  type InputAnswerMode, type InputDraft, type InputOptionDraft,
} from "../domain/input-answer-draft";
import { answerRuntime, readWrittenAnswer } from "../domain/answer-writing";
import { OrderItemsTable } from "./OrderItemsTable";
import { QuestionTestAnswer } from "./QuestionTestAnswer";
import type { RuntimeQuestion } from "./question-service";
import { TimeAnswer } from "./TimeAnswer";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

const LETTERS = "abcdefghijklmnopqrstuvwxyz";

/** Edits an answer without choices: written in the answer notation, or in detail: one input, a list of values, several inputs with their own label, unit and type, items to pick, or a picture. */
export function InputAnswerDialog({ question, manifestPath, supportedLanguages, locale, imageEditor, onClose, onApply }: {
  question: { question_no?: unknown; text_en?: unknown; text_vn?: unknown; explanation?: unknown; answer: Record<string, unknown> };
  manifestPath: string;
  supportedLanguages: Array<"en" | "vi">;
  locale: "en" | "vi";
  imageEditor: InlineImageEditor;
  onClose(): void;
  onApply(answer: Record<string, unknown>): void;
}) {
  const copy = (locale === "vi" ? vi : en).inputAnswerEditor;
  const [initial] = useState(() => openedAnswerDraft(question));
  const [draft, setDraft] = useState(initial);
  // Problems show once the person tries to apply, not while they are still filling in.
  const [showProblems, setShowProblems] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const writable = canWriteAnswer(question.answer);
  /** An uploaded picture becomes a file of the quiz; a chosen one already is. */
  const applyImage = async (picked: string) => {
    setError(null);
    try {
      const image = picked.startsWith("data:")
        ? (await window.getgo.saveQuizAsset(manifestPath, `question-${question.question_no}-answer`, picked)).reference : picked;
      setDraft(current => ({ ...current, image }));
    } catch (cause) {
      console.error("[GetGo Tools][Answer editor][picture save failed]", cause);
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const languages = supportedLanguages.length ? supportedLanguages : ["en" as const];
  const inputTypes = (["text", "number", "date", "time", "dropdown"] as const).map(value => ({ value, label: copy.types[value] }));

  const markdown = (value: string, label: string, onChange: (value: string) => void) =>
    <InlineMarkdownField value={value} label={label} locale={locale} manifestPath={manifestPath} editor={imageEditor} onChange={onChange} />;
  const languageLabel = (label: string, language: "en" | "vi") =>
    languages.length > 1 ? `${label} (${language === "en" ? copy.english : copy.vietnamese})` : label;

  const inputFields = (input: InputDraft, index: number): FormSchema[] => {
    const update = (next: Partial<InputDraft>) => setDraft(current => ({
      ...current, inputs: current.inputs.map((item, position) => position === index ? { ...item, ...next } : item),
    }));
    const texts = (label: string, keys: { en: "labelEn" | "unit"; vi: "labelVn" | "unitVn" }): FormField[] => languages.map(language => ({
      name: `${index}.${keys[language]}`, label: languageLabel(label, language), type: "custom",
      render: () => markdown(input[keys[language]], languageLabel(label, language), value => update({ [keys[language]]: value })),
    }));
    const answer: FormField = input.inputType === "dropdown" ? {
      name: `${index}.options`, label: copy.options, type: "custom",
      render: () => <EditTable<InputOptionDraft>
        ariaLabel={copy.options}
        rows={input.options}
        columns={[
          { key: "correct", dataKey: "value", title: copy.right, width: 72, field: { name: "correct", type: "checkbox" },
            renderEdit: ({ rowIndex }) => <input type="radio" className="input-answer-option-radio" name={`correct-option-${index}`}
              aria-label={copy.setRight.replace("{number}", String(rowIndex + 1))} checked={input.correctOption === rowIndex}
              onChange={() => update({ correctOption: rowIndex })} /> },
          ...languages.map(language => {
            const key = language === "en" ? "textEn" as const : "textVn" as const;
            const label = languageLabel(copy.option, language);
            return { key, dataKey: key, title: label, field: { name: key, type: "text" as const },
              renderEdit: ({ row, onChange }: { row: InputOptionDraft; onChange(field: keyof InputOptionDraft, value: unknown): void }) =>
                markdown(row[key], label, value => onChange(key, value)) };
          }),
        ]}
        onRowChange={(row, field, value) => update({ options: input.options.map((option, position) => position === row ? { ...option, [field]: String(value) } : option) })}
        onRowAdd={() => update({ options: [...input.options, { textEn: "", textVn: "" }] })}
        addLabel={copy.addOption}
        {...(input.options.length > 2 ? { onRowDelete: (row: number) => update({
          options: input.options.filter((_, position) => position !== row),
          correctOption: row === input.correctOption ? 0 : input.correctOption - (row < input.correctOption ? 1 : 0),
        }) } : {})}
      />,
    } : input.inputType === "time" ? {
      name: `${index}.correct`, label: copy.correct, type: "custom",
      render: () => <TimeAnswer value={input.correct} timeFormat={input.timeFormat} locale={locale} onChange={correct => update({ correct })} />,
    } : {
      name: `${index}.correct`, label: copy.correct,
      type: input.inputType === "date" ? "date" : "text",
      ...(input.inputType === "text" || input.inputType === "number" ? { helper: copy.listHint } : {}),
    };
    return [
      texts(copy.label, { en: "labelEn", vi: "labelVn" }),
      texts(copy.unit, { en: "unit", vi: "unitVn" }),
      { name: `${index}.inputType`, label: copy.inputType, type: "select", options: inputTypes, presentation: "segmented" },
      ...(input.inputType === "time" ? [{ name: `${index}.timeFormat`, label: copy.timeFormat, type: "select" as const, presentation: "segmented" as const,
        options: (["24h", "12h"] as const).map(value => ({ value, label: copy.timeFormats[value] })) }] : []),
      answer,
    ];
  };

  const sectionTitle = (input: InputDraft, index: number) => <span className="input-answer-section-title">
    <b>{copy.inputNumber.replace("{number}", String(index + 1))}</b>
    {/* The question's own wording for this part is shown, never edited here. */}
    {(["question_en", "question_vn"] as const).filter(key => typeof input.source?.[key] === "string" && languages.includes(key === "question_en" ? "en" : "vi"))
      .map(key => <span key={key}><PreviewValue manifestPath={manifestPath} value={input.source![key]} alt="" /></span>)}
    {draft.inputs.length > 2 && <Button variant="icon" color="danger" icon={<Trash2 />} title={copy.removeInput} aria-label={`${copy.removeInput} ${index + 1}`}
      onClick={() => setDraft(current => ({ ...current, inputs: current.inputs.filter((_, position) => position !== index) }))} />}
  </span>;

  /** The inputs a student gets for the written answer, as the app shows them. */
  const writtenPreview = () => {
    if (draft.mode !== "written" || draftProblem(draft)) return <small>{copy.previewEmpty}</small>;
    const answer = answerFromDraft(draft, question.answer);
    const runtime = answerRuntime(question, answer);
    const list = runtime.answerType === "multiple_answer" && !isItemAnswer(runtime);
    const several = runtime.inputParts?.length && !runtime.inputParts[0]!.label && runtime.inputParts.every(part => part.answerType === "multiple_answer");
    const order = list ? runtime.orderRequired : several ? !runtime.anyOrder : undefined;
    return <div className="input-answer-written-preview">
      {/* Only a picture of the inputs: it never takes the focus from the answer being written. */}
      <div inert className="question-preview-section">
        <AnswerHeading question={{ ...question, answer } as unknown as RuntimeQuestion} manifestPath={manifestPath} locale={locale} />
        <QuestionTestAnswer key={JSON.stringify(answer)} question={{ ...question, answer } as unknown as RuntimeQuestion} runtime={runtime} answer="" phase="answering"
          manifestPath={manifestPath} copy={(locale === "vi" ? vi : en).questionTest} onChange={() => undefined} />
      </div>
      {order !== undefined && <small>{order ? copy.previewOrder : copy.previewAnyOrder}</small>}
      {[runtime, ...runtime.inputParts ?? []].some(input => input.acceptedAnswers) && <small>{copy.previewAccepted}</small>}
    </div>;
  };

  // Shown in red at the field; the form then focuses and scrolls to the first one.
  const errors: Record<string, string> = {};
  if (showProblems && draftProblem(draft)) {
    if (draft.mode === "written") errors.written = copy.notationProblems[readWrittenAnswer(draft.written).problem!];
    else if (draft.mode === "image") errors.image = copy.imageMissing;
    else if (draft.mode === "order") errors.items = copy.problems[orderProblem(draft.items)!];
    else if (draft.mode === "list") errors.values = draft.values.length ? copy.problems.listNumber : copy.problems.values;
    else draft.inputs.slice(0, draft.mode === "single" ? 1 : undefined).forEach((input, index) => {
      const problem = inputProblem(input);
      if (problem) errors[`${index}.${input.inputType === "dropdown" ? "options" : "correct"}`] = copy.problems[problem];
    });
  }
  const defaultPrompt = draftProblem(draft) ? undefined
    : (locale === "vi" ? vi : en).questionTest.prompts[answerPrompt(answerRuntime(question, answerFromDraft(draft, question.answer)))];
  const fields: FormSchema[] = [
    { name: "mode", label: copy.mode, type: "select", presentation: "segmented", options: ([...(writable ? ["written" as const] : []), "single", "list", "inputs", "order", "image"] as const).map(value => ({ value, label: copy.modes[value] })) },
    ...(draft.mode === "written" ? [
      { name: "written", label: copy.correct, type: "textarea", maxLines: 8, helper: copy.writtenHint, placeholder: "12" },
      languages.map((language): FormField => {
        const key = language === "en" ? "unit" as const : "unitVn" as const;
        return { name: key, label: languageLabel(copy.unit, language), type: "custom",
          render: () => markdown(draft[key], languageLabel(copy.unit, language), value => setDraft(current => ({ ...current, [key]: value }))) };
      }),
      { name: "preview", label: copy.preview, type: "custom", render: writtenPreview },
    ] as FormSchema[] : draft.mode === "image" ? [{
      name: "image", label: copy.image, type: "custom",
      helper: copy.imageHint,
      render: () => <div className="input-answer-image">
        {draft.image && <PreviewValue manifestPath={manifestPath} value={draft.image} alt={copy.image} />}
        <Button icon={<Images />} onClick={() => imageEditor.onChooseInlineImage?.(image => void applyImage(image))}>
          {copy.chooseImage}
        </Button>
      </div>,
    }] as FormSchema[] : draft.mode === "order" ? [{
      name: "orderRequired", label: copy.pickOrderRequired, type: "checkbox",
    }, {
      name: "items", label: copy.items, type: "custom", helper: draft.orderRequired ? copy.itemsHint : copy.pickItemsHint,
      render: () => <OrderItemsTable items={draft.items} ordered={draft.orderRequired} languages={languages} locale={locale} markdown={markdown}
        onChange={items => setDraft(current => ({ ...current, items }))} />,
    }] as FormSchema[] : draft.mode === "list" ? [
      { name: "values", label: copy.values, type: "multi-tag", placeholder: copy.valuesPlaceholder,
        helper: copy.valuesHint },
      [
        { name: "valueType", label: copy.inputType, type: "select", presentation: "segmented", options: inputTypes.slice(0, 2) },
        { name: "separator", label: copy.separator, type: "text", helper: copy.separatorHint },
      ],
      { name: "orderRequired", label: copy.orderRequired, type: "checkbox" },
    ] as FormSchema[] : draft.mode === "single" ? inputFields(draft.inputs[0] ?? emptyInput(), 0)
      : draft.inputs.map((input, index): FormSchema => ({ section: sectionTitle(input, index), fields: inputFields(input, index) as FormField[] }))),
    languages.map((language): FormField => {
      const key = language === "en" ? "promptEn" as const : "promptVn" as const;
      return { name: key, label: languageLabel(copy.prompt, language), type: "text", helper: copy.promptHint, placeholder: defaultPrompt };
    }),
  ];
  const values: Record<string, unknown> = {
    mode: draft.mode, promptEn: draft.promptEn, promptVn: draft.promptVn, written: draft.written, values: draft.values, valueType: draft.valueType, orderRequired: draft.orderRequired, separator: draft.separator,
    ...Object.fromEntries(draft.inputs.flatMap((input, index) =>
      (["correct", "inputType", "timeFormat"] as const).map(key => [`${index}.${key}`, input[key]]))),
  };
  const change = (name: string, value: unknown) => setDraft(current => {
    if (name === "mode") return switchedAnswerDraft(current, value as InputAnswerMode, question);
    const [position, key] = name.split(".");
    if (!key) return { ...current, [name]: value };
    return { ...current, inputs: current.inputs.map((input, index) => index !== Number(position) ? input
      : key === "inputType" ? withInputType(input, value as QuizInputType) : { ...input, [key]: String(value ?? "") }) };
  });

  return <DialogFrame presentation="modal" className="input-answer-dialog" title={copy.title} busy={false} error={error}
    submitLabel={copy.apply} cancelLabel={copy.cancel} onClose={onClose}
    onSubmit={() => {
      if (JSON.stringify(draft) === JSON.stringify(initial)) onClose();
      else if (draftProblem(draft)) setShowProblems(true);
      else onApply(answerFromDraft(draft, question.answer));
    }}>
    <div className="input-answer-editor">
      {(draft.mode === "single" || draft.mode === "inputs" || draft.mode === "order") && <div className="input-answer-insert">
        <small>{draft.mode === "order" ? copy.itemMarkdownHint : copy.markdownHint}</small>
        <InlineInsertHeaderAction locale={locale} chooseImage={{ current: imageEditor.onChooseInlineImage ?? null }} />
      </div>}
      <Form fields={fields} values={values} errors={errors} autoFocus={false} onChange={change} />
      {draft.mode === "inputs" && draft.inputs.length < LETTERS.length && <Button icon={<Plus />}
        onClick={() => setDraft(current => ({ ...current, inputs: [...current.inputs, emptyInput()] }))}>{copy.addInput}</Button>}
    </div>
  </DialogFrame>;
}
