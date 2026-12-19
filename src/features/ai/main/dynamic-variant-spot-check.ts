import type { QuizQuestionRecord } from "../../../shared/domain/models.js"
import type { DynamicPreviewValidator } from "./dynamic-preview-validation.js"
import { isAiServiceUnavailableError } from "./ai-service-availability.js"
import type { LocalAiService } from "./local-ai.js"

/** Random variants independently solved together in one request per generator. */
export const spotCheckVariantCount = 3

/**
 * Has the AI solve a few random variants of a generator. A variant whose story is impossible, whose answer is not
 * unique, or whose stored answer is wrong means the generator's parameters break the puzzle for some draws.
 * Returns the defects found; an empty list means every checked variant was solved to its stored answer.
 */
export async function spotCheckDynamicVariants(input: {
  service: LocalAiService
  validatePreview: DynamicPreviewValidator
  record: QuizQuestionRecord
  quizSharedCode: string
  imagePaths?: string[]
  context: { contestId: string; quizId: string; title: string; sharedContext?: unknown }
  count?: number
}): Promise<string[]> {
  const validation = await input.validatePreview({
    record: input.record as Parameters<DynamicPreviewValidator>[0]["record"],
    quizSharedCode: input.quizSharedCode,
    sampleVariants: input.count ?? spotCheckVariantCount,
  })
  if (validation.status === "error") return validation.diagnostics
  const variants = (validation.variants ?? []) as QuizQuestionRecord[]
  let defects: string[]
  try {
    defects = await input.service.checkQuestionAnswers({
      questions: variants,
      imagePaths: input.imagePaths,
      sharedContext: input.context.sharedContext,
    })
  } catch (cause) {
    if (isAiServiceUnavailableError(cause)) throw cause
    return [`The AI could not verify the random variants: ${cause instanceof Error ? cause.message : String(cause)}`]
  }
  return defects.flatMap((defect, index) => {
    if (!defect.trim()) return []
    const summary = String(variants[index]?.text_en ?? "").replace(/\s+/g, " ").slice(0, 160)
    return [`Random variant ${index + 1} (${summary}…): ${defect.replace(/\s+/g, " ").trim().slice(0, 300)}`]
  })
}
