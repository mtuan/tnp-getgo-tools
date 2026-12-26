import { useState } from "react";
import { Images, Plus, Trash2 } from "lucide-react";
import type { QuizInputType } from "@tnp/getgo-logics/domain";
import { Button } from "../../../shared/ui/Button";
import { DialogFrame } from "../../../shared/ui/DialogFrame";
import { EditTable } from "../../../shared/ui/EditTable";
import { Form, type FormField, type FormSchema } from "../../../shared/ui/Form";
import { InlineInsertHeaderAction } from "../../../shared/ui/InlineInsertHeaderAction";
import { InlineMarkdownField, PreviewValue, type InlineImageEditor } from "../../../shared/ui/QuestionPreview";
import {
  answerFromDraft, draftProblem, emptyInput, inputAnswerDraft, inputProblem, inputValues, orderProblem, withAnswerMode, withInputType,
  type InputAnswerMode, type InputDraft, type InputOptionDraft,
} from "../domain/input-answer-draft";
import { OrderItemsTable } from "./OrderItemsTable";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

const LETTERS = "abcdefghijklmnopqrstuvwxyz";

/** Edits an answer without choices: one input, a list of values, several inputs with their own label, unit and type, items to pick in order, or a picture. */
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
  const [initial] = useState(() => inputAnswerDraft(question));
  const [draft, setDraft] = useState(initial);
  // Problems show once the person tries to apply, not while they are still filling in.
  const [showProblems, setShowProblems] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
    } : {
      name: `${index}.correct`, label: copy.correct,
      type: input.inputType === "date" || input.inputType === "time" ? input.inputType : "text",
      ...(input.inputType === "text" || input.inputType === "number" ? { helper: copy.listHint } : {}),
    };
    return [
      texts(copy.label, { en: "labelEn", vi: "labelVn" }),
      texts(copy.unit, { en: "unit", vi: "unitVn" }),
      { name: `${index}.inputType`, label: copy.inputType, type: "select", options: inputTypes, presentation: "segmented" },
      answer,
      ...(inputValues(input) ? [{ name: `${index}.orderRequired`, label: copy.orderRequired, type: "checkbox" as const }] : []),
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

  // Shown in red at the field; the form then focuses and scrolls to the first one.
  const errors: Record<string, string> = {};
  if (showProblems && draftProblem(draft)) {
    if (draft.mode === "image") errors.image = copy.imageMissing;
    else if (draft.mode === "order") errors.items = copy.problems[orderProblem(draft.items)!];
    else if (draft.mode === "list") errors.values = draft.values.length ? copy.problems.listNumber : copy.problems.values;
    else draft.inputs.slice(0, draft.mode === "single" ? 1 : undefined).forEach((input, index) => {
      const problem = inputProblem(input);
      if (problem) errors[`${index}.${input.inputType === "dropdown" ? "options" : "correct"}`] = copy.problems[problem];
    });
  }
  const fields: FormSchema[] = [
    { name: "mode", label: copy.mode, type: "select", presentation: "segmented", options: (["single", "list", "inputs", "order", "image"] as const).map(value => ({ value, label: copy.modes[value] })) },
    ...(draft.mode === "image" ? [{
      name: "image", label: copy.image, type: "custom",
      helper: copy.imageHint,
      render: () => <div className="input-answer-image">
        {draft.image && <PreviewValue manifestPath={manifestPath} value={draft.image} alt={copy.image} />}
        <Button icon={<Images />} onClick={() => imageEditor.onChooseInlineImage?.(image => void applyImage(image))}>
          {copy.chooseImage}
        </Button>
      </div>,
    }] as FormSchema[] : draft.mode === "order" ? [{
      name: "items", label: copy.items, type: "custom", helper: copy.itemsHint,
      render: () => <OrderItemsTable items={draft.items} languages={languages} locale={locale} markdown={markdown}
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
  ];
  const values: Record<string, unknown> = {
    mode: draft.mode, values: draft.values, valueType: draft.valueType, orderRequired: draft.orderRequired, separator: draft.separator,
    ...Object.fromEntries(draft.inputs.flatMap((input, index) =>
      (["correct", "inputType", "orderRequired"] as const).map(key => [`${index}.${key}`, input[key]]))),
  };
  const change = (name: string, value: unknown) => setDraft(current => {
    if (name === "mode") return withAnswerMode(current, value as InputAnswerMode);
    const [position, key] = name.split(".");
    if (!key) return { ...current, [name]: value };
    return { ...current, inputs: current.inputs.map((input, index) => index !== Number(position) ? input
      : key === "inputType" ? withInputType(input, value as QuizInputType) : { ...input, [key]: key === "orderRequired" ? value === true : String(value ?? "") }) };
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
