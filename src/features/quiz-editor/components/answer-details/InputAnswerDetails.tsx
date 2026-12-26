import { answerText } from "@tnp/getgo-logics/domain"
import { Form, type FormSchema } from "../../../../shared/ui/Form"
import { inputCorrectFieldType } from "../../domain/input-answer-field"
import en from "../../../../shared/localization/en.json"
import vi from "../../../../shared/localization/vi.json"
import type { AnswerDetailsProps } from "./types"

export function InputAnswerDetails({ answer, onChange, locale = "en" }: AnswerDetailsProps) {
  const copy = (locale === "vi" ? vi : en).quizCompare
  const inputTypes = [
    { value: "text", label: copy.inputTypeString },
    { value: "number", label: copy.inputTypeNumeric },
    { value: "date", label: copy.inputTypeDate },
    { value: "time", label: copy.inputTypeTime },
    ...(answer.inputType === "dropdown" ? [{ value: "dropdown", label: copy.inputTypeDropdown }] : []),
  ]
  const inputType = ["text", "number", "date", "time", "dropdown"].includes(String(answer.inputType)) ? String(answer.inputType) : "number"
  const fields: FormSchema[] = [
    { name: "correct", label: copy.correctField, type: inputCorrectFieldType(answer) },
    { name: "unit", label: copy.unitField, type: "text" },
    { name: "inputType", label: copy.inputTypeField, type: "select", options: inputTypes },
  ]
  return <Form fields={fields} values={{ correct: typeof answer.correct === "object" ? answerText(answer.correct) : answer.correct, unit: answer.unit, inputType }} autoFocus={false} onChange={(name, value) => onChange({ ...answer, type: "input", choices: undefined, [name]: name === "unit" ? value || undefined : value })} />
}
