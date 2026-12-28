import { answerText } from "@tnp/getgo-logics/domain"
import type { QuizQuestionRecord, StaticQuestionAnswerResult } from "../../../shared/domain/models.js"
import { sanitizeQuestionForAi } from "../domain/ai-question-sanitizer.js"
import { explanationMissesAnswer } from "../domain/answer-agreement.js"
import type { CliAiProvider } from "./cli-ai-provider.js"
import { staticAnswerVerificationRules } from "../domain/conversation-commands.js"


const outputSchema = {
  type: "object",
  additionalProperties: false,
  required: ["verdict", "reason", "correctChoice", "correctValue", "explanation"],
  properties: {
    verdict: { type: "string", enum: ["correct", "fixed", "needs_review"] },
    reason: { type: "string", description: "Short note for the administrator: what was fixed, why a person must review it, or a one-line solution when correct." },
    correctChoice: { type: "string", description: "Only for verdict fixed: the correct existing choice key, or an empty string for a non-choice answer. When question.answer has several correct keys (a list in correct, or answerCount above 1), return all of them separated by commas, such as \"C, D\". Empty for other verdicts." },
    correctValue: { type: "string", description: "Only for verdict fixed: the correct answer value as plain text, without its unit. Empty for other verdicts." },
    explanation: {
      type: "object",
      additionalProperties: false,
      required: ["en", "vi"],
      description: "For verdicts correct and fixed: complete English and Vietnamese explanations in the required style. Empty strings for needs_review.",
      properties: { en: { type: "string" }, vi: { type: "string" } },
    },
  },
} as const

type VerificationInput = { question: QuizQuestionRecord; context?: Record<string, unknown>; imagePaths?: string[]; comment?: string }

function storedCorrect(question: QuizQuestionRecord) {
  const answer = question.answer && typeof question.answer === "object" && !Array.isArray(question.answer)
    ? question.answer as Record<string, unknown> : {}
  const hasChoices = Boolean(answer.choices && typeof answer.choices === "object")
  const correct = answer.correct === undefined || answer.correct === null ? "" : answerText(answer.correct)
  return { correctChoice: hasChoices ? correct : "", correctValue: correct }
}

/**
 * Checks a static question's stored answer and explanations and returns a verdict. "fixed" carries a corrected
 * answer and explanations; "correct" keeps the stored answer and carries explanations rewritten in the house style;
 * "needs_review" returns the stored answer unchanged (answerOnly), so nothing is rewritten.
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
  if (verdict === "needs_review") return {
    verdict, aiResponse: reason || "Needs review.",
    answerOnly: true, ...storedCorrect(input.question), explanation: { en: "", vi: "" }, model: response.model,
  }
  const explanation = value.explanation
  if (typeof explanation?.en !== "string" || typeof explanation.vi !== "string" || !explanation.en.trim() || !explanation.vi.trim())
    throw new Error(verdict === "fixed" ? "AI returned an incomplete answer fix." : "AI returned no restyled explanations.")
  // A correct answer is never changed: only the explanations are rewritten in the house style.
  const answer = verdict === "correct" ? storedCorrect(input.question) : value
  if (typeof answer.correctChoice !== "string" || typeof answer.correctValue !== "string")
    throw new Error("AI returned an incomplete answer fix.")
  // Explanations that end somewhere else than the answer beside them are never proposed.
  const expected = answer.correctChoice.trim() || answer.correctValue.trim()
  const result: StaticQuestionAnswerResult = {
    verdict, aiResponse: reason,
    correctChoice: answer.correctChoice.trim(), correctValue: answer.correctValue.trim(),
    explanation: { en: explanation.en.trim(), vi: explanation.vi.trim() }, model: response.model,
  }
  if ([explanation.en, explanation.vi].some(text => explanationMissesAnswer(text, expected))) return {
    verdict: "needs_review", aiResponse: `The new explanation does not reach the answer ${expected}, so nothing was changed. ${reason}`.trim(),
    answerOnly: true, ...storedCorrect(input.question), explanation: { en: "", vi: "" }, model: response.model,
    rejected: { reasons: [`The new explanation does not reach the answer ${expected}.`], result },
  }
  return result
}
