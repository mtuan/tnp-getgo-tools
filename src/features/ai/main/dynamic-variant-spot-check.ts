import type { QuizQuestionRecord } from "../../../shared/domain/models.js"
import { verifyStaticAnswerCommand } from "../domain/conversation-commands.js"
import type { DynamicPreviewValidator } from "./dynamic-preview-validation.js"
import { isAiServiceUnavailableError } from "./ai-service-availability.js"
import type { LocalAiService } from "./local-ai.js"

/** Random variants the AI solves on its own per generator; each runs in parallel. */
export const spotCheckVariantCount = 3

const spotCheckInstruction = [
  "This is one random variant of a dynamic question. Solve it independently from its own numbers and wording.",
  "Return verdict \"correct\" only when the story is possible (every count and amount at every step is a valid whole value where the story needs one) and the stored answer is the one and only correct choice.",
  "Return \"fixed\" when a different choice is the correct one, and \"needs_review\" when the story is impossible or more than one choice (or none) is correct.",
  "Judge only the answer: the stored explanation is left out on purpose. Put the concrete problem in the reason, with the numbers. Keep the explanation short; it is not saved.",
].join(" ")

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
  context: { contestId: string; quizId: string; title: string }
  count?: number
}): Promise<string[]> {
  const validation = await input.validatePreview({
    record: input.record as Parameters<DynamicPreviewValidator>[0]["record"],
    quizSharedCode: input.quizSharedCode,
    sampleVariants: input.count ?? spotCheckVariantCount,
  })
  if (validation.status === "error") return validation.diagnostics
  const variants = (validation.variants ?? []) as QuizQuestionRecord[]
  const results = await Promise.all(variants.map(async (variant, index) => {
    const question = { ...variant, question_no: input.record.question_no, explanation: undefined } as QuizQuestionRecord
    const result = await input.service.answerStaticQuestion({
      question,
      imagePaths: input.imagePaths ?? [],
      comment: `${verifyStaticAnswerCommand.name} ${spotCheckInstruction}`,
      context: {
        ...input.context,
        commandInstruction: spotCheckInstruction,
        conversationMode: false,
        questionDataOnly: true,
      },
    }).catch(cause => isAiServiceUnavailableError(cause) ? Promise.reject(cause) : ({ verdict: "needs_review" as const, aiResponse: `The AI could not solve it: ${cause instanceof Error ? cause.message : String(cause)}` }))
    if (result.verdict === "correct" || !result.verdict) return undefined
    // "fixed" with the stored choice only means the AI wanted a better explanation, which is not judged here.
    const stored = (variant as { answer?: { correct?: unknown } }).answer?.correct
    if (result.verdict === "fixed" && "correctChoice" in result && typeof stored === "string" && result.correctChoice === stored) return undefined
    const reason = (result.aiResponse ?? "").replace(/\s+/g, " ").slice(0, 300)
    const summary = String((variant as { text_en?: unknown }).text_en ?? "").replace(/\s+/g, " ").slice(0, 160)
    return `Random variant ${index + 1} (${summary}…): the AI found ${result.verdict === "fixed" ? "a different correct answer" : "it impossible or ambiguous"}. ${reason}`
  }))
  return results.filter((defect): defect is string => Boolean(defect))
}
