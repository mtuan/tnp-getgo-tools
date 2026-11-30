import { Form, type FormSchema } from "../../../../shared/ui/Form"
import en from "../../../../shared/localization/en.json"
import vi from "../../../../shared/localization/vi.json"
import type { AnswerDetailsProps } from "./types"

const valuesFrom = (value: unknown): string[] => (Array.isArray(value) ? value : [value])
  .map(item => String(item ?? "").trim())
  .filter(Boolean)

export function MultipleAnswerDetails({ answer, onChange, locale = "en" }: AnswerDetailsProps) {
  const copy = (locale === "vi" ? vi : en).quizCompare
  const fields: FormSchema[] = [
    { name: "correct", label: copy.answersField, type: "multi-tag", helper: copy.answersFieldDescription, placeholder: copy.addAnswerPlaceholder },
    { name: "inputType", label: copy.inputTypeField, type: "select", options: [{ value: "number", label: copy.inputTypeNumeric }, { value: "text", label: copy.inputTypeString }] },
    { name: "orderRequired", label: copy.orderField, type: "select", options: [{ value: "false", label: copy.orderUnordered }, { value: "true", label: copy.orderOrdered }] },
    { name: "separator", label: copy.separatorField, type: "text", placeholder: copy.separatorPlaceholder, helper: copy.separatorDescription },
  ]
  return <Form
    fields={fields}
    values={{ correct: valuesFrom(answer.correct), inputType: answer.inputType === "text" ? "text" : "number", orderRequired: String(answer.orderRequired === true), separator: String(answer.separator ?? "") }}
    autoFocus={false}
    onChange={(name, value) => onChange({
      ...answer,
      type: "multiple_answer",
      choices: undefined,
      inputs: undefined,
      correct: name === "correct" ? value : valuesFrom(answer.correct),
      inputType: name === "inputType" ? String(value) : answer.inputType === "text" ? "text" : "number",
      orderRequired: name === "orderRequired" ? value === "true" : answer.orderRequired === true,
      separator: name === "separator" ? String(value) || undefined : answer.separator,
    })}
  />
}
