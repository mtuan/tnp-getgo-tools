import type { ContestQuizQuestionRecord } from "../../../shared/domain/models.js"
import { currentQuizBuilderApiVersion } from "../../../shared/domain/models.js"
import { matchStaticQuestionCommand } from "../domain/conversation-commands.js"
import { questionHasDynamicParams } from "../../quiz-editor/domain/question-dynamics.js"
import { normalizeOtherChoiceAnswer } from "../../quiz-editor/domain/question-other-choice.js"
import { contentValuesEqual } from "../../quiz-editor/domain/question-comparison.js"
import type { CompetitionQuestionV2 } from "../../topics/domain/content-v2.js"
import { withGroupedContentV3 } from "../../topics/repository/content-source.js"
import { loadContentV2Question, loadContentV2Quiz, loadContentV2Topic, saveContentV2Question } from "../../topics/repository/content-v2-repository.js"
import { compileDynamicQuestion } from "./dynamic-question-compiler.js"
import type { DynamicPreviewValidator } from "./dynamic-preview-validation.js"
import type { LocalAiService } from "./local-ai.js"

export type DynamicSyncOutcome =
  | { status: "not-dynamic" }
  | { status: "updated" | "already-matches"; message?: string }
  | { status: "failed"; message: string }

const editableFields = new Set(["questionGeneratorTs", "explanationGeneratorTs", "originParamsTs"])

function staticRecord(question: CompetitionQuestionV2): ContestQuizQuestionRecord {
  return {
    question_no: Number(question.id.match(/^q(\d+)$/i)?.[1] ?? question.order + 1),
    category: question.category,
    text_en: question.text.en, text_vn: question.text.vi, image_datas: question.assets,
    answer: question.answer, explanation: question.explanation,
    ...(question.aiInstruction ? { aiInstruction: question.aiInstruction } : {}),
  } as ContestQuizQuestionRecord
}

/**
 * After a static question's answer or explanation was fixed, runs /match-static so a genuinely parameterized dynamic
 * version reproduces the new Static question with its original parameters. The result is saved only when the
 * original parameters reproduce Static (content, answer and both explanations) and random samples still generate.
 */
export async function syncDynamicWithStatic(input: {
  root: string
  topicId: string
  quizId: string
  quizTitle: string
  questionId: string
  service: LocalAiService
  validatePreview: DynamicPreviewValidator
  imagePaths: string[]
}): Promise<DynamicSyncOutcome> {
  const { root, topicId, quizId, questionId } = input
  const [question, quiz] = await withGroupedContentV3(root, () => Promise.all([
    loadContentV2Question(root, topicId, quizId, questionId), loadContentV2Quiz(root, topicId, quizId),
  ]))
  if (question.type !== "competition-question" || !question.dynamic || !questionHasDynamicParams(question.dynamic))
    return { status: "not-dynamic" }
  const dynamic = question.dynamic
  const record = { ...staticRecord(question), authoringMode: "advanced-dynamic", advancedDynamic: dynamic } as ContestQuizQuestionRecord
  const fix = await input.service.fixDynamicQuestion({
    originalQuestion: record,
    currentCode: dynamic,
    currentSummary: { parameterizedValues: [], explanation: "Existing generated question code.", assumptions: [], warnings: [], confidence: 1 },
    context: {
      contestId: topicId, quizId, title: input.quizTitle, questionId,
      ...(quiz.type === "competition-paper" ? { supportedLanguages: quiz.supportedLanguages } : {}),
      quizSharedCode: quiz.sharedCode ?? "",
      dynamicCodeConversation: true,
      dynamicConversationInstruction: matchStaticQuestionCommand.instruction,
      imagePaths: input.imagePaths,
    },
    instructions: matchStaticQuestionCommand.name,
    provider: "cli",
  })
  if (fix.changes.some(change => !editableFields.has(change.field)))
    return { status: "failed", message: "The AI tried to change the dynamic parameters, so the dynamic version was not updated." }
  const candidate = { ...dynamic, ...Object.fromEntries(fix.changes.map(change => [change.field, change.source])) }
  const previewRecord = { ...record, answer: normalizeOtherChoiceAnswer(record.answer), advancedDynamic: candidate } as ContestQuizQuestionRecord
  const sharedCode = quiz.sharedCode ?? ""
  // The first check runs original parameters against Static content and answer plus random samples; the second
  // compares the generated explanation with the static explanation.
  const content = await input.validatePreview({ record: previewRecord, quizSharedCode: sharedCode })
  const explanation = content.status === "passed"
    ? await input.validatePreview({ record: previewRecord, quizSharedCode: sharedCode, matchStaticExplanation: true })
    : content
  if (content.status === "error" || explanation.status === "error") {
    const diagnostics = (content.status === "error" ? content.diagnostics : explanation.status === "error" ? explanation.diagnostics : [])
    return { status: "failed", message: `${fix.changes.length ? "The AI update" : "The dynamic version"} does not reproduce Static: ${diagnostics.join(" ").slice(0, 300)}` }
  }
  if (!fix.changes.length) return { status: "already-matches" }
  const compiledJs = await compileDynamicQuestion({ ...record, advancedDynamic: candidate })
  return withGroupedContentV3(root, async () => {
    const latest = await loadContentV2Question(root, topicId, quizId, questionId)
    if (latest.type !== "competition-question" || !contentValuesEqual(latest.dynamic, dynamic)
      || !contentValuesEqual(latest.answer, question.answer) || !contentValuesEqual(latest.explanation, question.explanation))
      return { status: "failed" as const, message: "The question was edited while its dynamic version was being updated, so the update was not saved." }
    const topic = await loadContentV2Topic(root, topicId)
    await saveContentV2Question(root, topic, quiz, {
      ...latest,
      dynamic: { ...candidate, compiledJs, quizBuilderApiVersion: currentQuizBuilderApiVersion },
      dynamicValidation: { status: "passed" },
      reviewStages: { static: false, dynamic: false },
    })
    return { status: "updated" as const, message: fix.explanation.replace(/\s+/g, " ").slice(0, 300) }
  })
}
