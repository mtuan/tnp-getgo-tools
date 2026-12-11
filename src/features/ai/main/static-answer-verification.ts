import type { QuizQuestionRecord, StaticQuestionAnswerResult } from "../../../shared/domain/models.js"
import { sanitizeQuestionForAi } from "../domain/ai-question-sanitizer.js"
import type { CliAiProvider } from "./cli-ai-provider.js"
import { staticAnswerVerificationRules } from "../domain/conversation-commands.js"


const outputSchema = {
  type: "object",
  additionalProperties: false,
  required: ["verdict", "reason", "correctChoice", "correctValue", "explanation"],
  properties: {
    verdict: { type: "string", enum: ["correct", "fixed", "needs_review"] },
    reason: { type: "string", description: "Short note for the administrator: what was fixed, why a person must review it, or a one-line solution when correct." },
    correctChoice: { type: "string", description: "Only for verdict fixed: the correct existing choice key, or an empty string for a non-choice answer. Empty for other verdicts." },
    correctValue: { type: "string", description: "Only for verdict fixed: the correct answer value as plain text, without its unit. Empty for other verdicts." },
    explanation: {
      type: "object",
      additionalProperties: false,
      required: ["en", "vi"],
      description: "Only for verdict fixed: complete English and Vietnamese explanations. Empty strings for other verdicts.",
      properties: { en: { type: "string" }, vi: { type: "string" } },
    },
  },
} as const

type VerificationInput = { question: QuizQuestionRecord; context?: Record<string, unknown>; imagePaths?: string[]; comment?: string }

function storedCorrect(question: QuizQuestionRecord) {
  const answer = question.answer && typeof question.answer === "object" && !Array.isArray(question.answer)
    ? question.answer as Record<string, unknown> : {}
  const hasChoices = Boolean(answer.choices && typeof answer.choices === "object")
  const correct = answer.correct === undefined || answer.correct === null ? "" : String(answer.correct)
  return { correctChoice: hasChoices ? correct : "", correctValue: correct }
}

/**
 * Checks a static question's stored answer and explanations and returns a verdict. Only a "fixed" verdict carries
 * new content; "correct" and "needs_review" return the stored answer unchanged (answerOnly), so nothing is rewritten.
 */
export async function verifyStaticAnswer(provider: CliAiProvider, input: VerificationInput): Promise<StaticQuestionAnswerResult> {
  const response = await provider.generate({
    promptCacheKey: "getgo-static-answer-verify-v1",
    systemPrompt: `Verify a stored quiz question's answer and its English and Vietnamese explanations.\n${staticAnswerVerificationRules}`,
    payload: {
      task: "verify-static-answer",
      currentDate: new Date().toISOString().slice(0, 10),
      administratorInstructions: input.comment?.trim() || "",
      question: {
        ...sanitizeQuestionForAi(input.question),
        explanation: input.question.explanation ?? null,
        ...(input.question.solutions === undefined ? {} : { solutions: input.question.solutions }),
      },
      context: { ...(input.context ?? {}), imagePaths: input.imagePaths ?? [] },
    },
    outputSchema,
  })
  const value = response.output as { verdict?: unknown; reason?: unknown; correctChoice?: unknown; correctValue?: unknown; explanation?: { en?: unknown; vi?: unknown } }
  const verdict = value.verdict
  if (verdict !== "correct" && verdict !== "fixed" && verdict !== "needs_review")
    throw new Error("AI returned no verification verdict.")
  const reason = typeof value.reason === "string" ? value.reason.trim() : ""
  if (verdict !== "fixed") return {
    verdict, aiResponse: reason || (verdict === "correct" ? "Verified: correct." : "Needs review."),
    answerOnly: true, ...storedCorrect(input.question), explanation: { en: "", vi: "" }, model: response.model,
  }
  const explanation = value.explanation
  if (typeof value.correctChoice !== "string" || typeof value.correctValue !== "string"
    || typeof explanation?.en !== "string" || typeof explanation.vi !== "string" || !explanation.en.trim() || !explanation.vi.trim())
    throw new Error("AI returned an incomplete answer fix.")
  return {
    verdict, aiResponse: reason,
    correctChoice: value.correctChoice.trim(), correctValue: value.correctValue.trim(),
    explanation: { en: explanation.en.trim(), vi: explanation.vi.trim() }, model: response.model,
  }
}
