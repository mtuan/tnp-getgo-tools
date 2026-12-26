import { QuestionAssetInput } from "../../../../shared/ui/QuestionAssetInput"
import en from "../../../../shared/localization/en.json"
import vi from "../../../../shared/localization/vi.json"
import type { AnswerDetailsProps } from "./types"

/** A question answered with a drawing: the answer is a picture to compare it with. */
export function ImageAnswerDetails({ answer, onChange, locale, manifestPath, questionNo }: AnswerDetailsProps) {
  if (!manifestPath) return null
  const label = (locale === "vi" ? vi : en).inputAnswerEditor.image
  return <QuestionAssetInput manifestPath={manifestPath} suggestedName={`question-${questionNo}-answer`} label={label}
    value={typeof answer.correct === "string" ? answer.correct : undefined}
    onChange={correct => onChange({ ...answer, type: "image", correct })} />
}
