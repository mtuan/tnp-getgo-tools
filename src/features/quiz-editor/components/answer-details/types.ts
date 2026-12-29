import type { IQuizInputPresentation, QuizInputType } from "@tnp/getgo-logics/domain"

export interface EditableAnswer extends Record<string, unknown> {
  type: string
  correct: unknown
  choices?: Record<string, unknown>
  choices_vn?: Record<string, string>
  inputs?: Array<IQuizInputPresentation & {
    question_en?: string
    question_vn?: string
    type?: "input" | "multiple_answer"
    correct?: string | string[] | Record<string, string>
    inputType?: QuizInputType
    orderRequired?: boolean
    separator?: string
    unit?: string
    solutionRequired?: boolean
  }>
  /** The question's own line above the answer. */
  prompt_en?: string
  prompt_vn?: string
  unit?: string
  inputType?: string
  solutionRequired?: boolean
  orderRequired?: boolean
  separator?: string
  fixed?: boolean
  otherChoiceKey?: string
}

export interface AnswerDetailsProps {
  answer: EditableAnswer
  onChange(answer: EditableAnswer): void
  locale?: "en" | "vi"
  manifestPath?: string
  questionNo?: string | number
  supportedLanguages?: Array<"en" | "vi">
}
