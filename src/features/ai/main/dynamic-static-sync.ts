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
import { withQuizWriteLock } from "./quiz-write-lock.js"
import { missingVietnameseDefect } from "../../quiz-editor/domain/dynamic-variant-checks.js"
import { spotCheckDynamicVariants } from "./dynamic-variant-spot-check.js"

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
/** Explanation generator for a fixed (non-parameterized) dynamic question: returns the static explanation as is. */
export function staticExplanationGenerator(explanation: { en?: string; vi?: string }) {
  return `({}) => ({\n  en: ${JSON.stringify(explanation.en ?? "")},\n  vi: ${JSON.stringify(explanation.vi ?? "")},\n})`
}

export async function syncDynamicWithStatic(input: {
  root: string
  topicId: string
  quizId: string
  quizTitle: string
  questionId: string
  service: LocalAiService
  validatePreview: DynamicPreviewValidator
  imagePaths: string[]
  /** True when the answer changed, not only the explanation. */
  answerChanged?: boolean
  /** Code to try instead of the saved one, such as small edits made by a script. The first that reproduces Static is saved without the AI; otherwise the AI starts from the last. */
  startFrom?: (dynamic: NonNullable<CompetitionQuestionV2["dynamic"]>) => Promise<Array<NonNullable<CompetitionQuestionV2["dynamic"]>>>
  /**
   * Only the Vietnamese options were added. The dynamic version gets those and nothing else: its explanation is left alone, a version
   * that did not match Static before (`previousAnswer`) is not touched, and the review status stays.
   */
  optionsOnly?: { previousAnswer: CompetitionQuestionV2["answer"] }
  /** Resumes one Codex session under this key across questions, so the skill and helper code are read once. */
  sessionKey?: string
}): Promise<DynamicSyncOutcome> {
  const { root, topicId, quizId, questionId } = input
  const [question, quiz] = await withGroupedContentV3(root, () => Promise.all([
    loadContentV2Question(root, topicId, quizId, questionId), loadContentV2Quiz(root, topicId, quizId),
  ]))
  if (question.type !== "competition-question" || !question.dynamic) return { status: "not-dynamic" }
  const dynamic = question.dynamic
  const record = { ...staticRecord(question), authoringMode: "advanced-dynamic", advancedDynamic: dynamic } as ContestQuizQuestionRecord
  // A fixed template without parameters only needs the static explanation copied in; no AI call is needed.
  const fixedTemplate = !questionHasDynamicParams(dynamic) && !input.answerChanged && !question.explanation?.images?.length
  const sharedCode = quiz.sharedCode ?? ""
  const check = async (candidate: typeof dynamic, answer: unknown = record.answer) => {
    const previewRecord = { ...record, answer: normalizeOtherChoiceAnswer(answer as typeof record.answer), advancedDynamic: candidate } as ContestQuizQuestionRecord
    // Original parameters must reproduce Static content and answer, random samples must generate, and the generated
    // explanation must equal the static one.
    const [content, explanation] = await Promise.all([
      // Without the exact check, a version that misses only Vietnamese text passes.
      input.validatePreview({ record: previewRecord, quizSharedCode: sharedCode, ...(input.optionsOnly ? { requireExactOrigin: true, ignoreExplanation: true } : {}) }),
      input.optionsOnly ? { status: "ready" as const } : input.validatePreview({ record: previewRecord, quizSharedCode: sharedCode, matchStaticExplanation: true }),
    ])
    if (content.status === "error") return content.diagnostics
    return explanation.status === "error" ? explanation.diagnostics : []
  }
  if (fixedTemplate) {
    const candidate = { ...dynamic, explanationGeneratorTs: staticExplanationGenerator(question.explanation ?? {}) }
    const diagnostics = await check(candidate)
    if (diagnostics.length) return { status: "failed", message: `The copied explanation does not reproduce Static: ${diagnostics.join(" ").slice(0, 600)}` }
    return save(candidate, "Copied the static explanation into the fixed dynamic version.")
  }
  // The AI writes code without running it, so exact text often misses by a character, a line break or indentation.
  // Each failed attempt goes back to the AI with the exact expected and generated text, up to three attempts.
  let current = dynamic
  let diagnostics: string[] = []
  let changed = false
  if (input.optionsOnly) {
    const missing = await check(dynamic)
    if (!missing.length) return { status: "already-matches" }
    // The original version can match already while new versions still show English options.
    if (!missing.every(item => item.includes(missingVietnameseDefect) || item.includes("holds Vietnamese option texts")) && (await check(dynamic, input.optionsOnly.previousAnswer)).length)
      return { status: "failed", message: "The dynamic version already differed from Static before the translation, so it was not changed." }
  }
  if (input.startFrom) {
    for (const candidate of await input.startFrom(dynamic)) {
      current = candidate
      changed = !contentValuesEqual(current, dynamic)
      diagnostics = await check(current)
      if (!diagnostics.length) return changed ? save(current, "Updated the options of the dynamic version.") : { status: "already-matches" }
    }
  }
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const fix = await input.service.fixDynamicQuestion({
      originalQuestion: record,
      currentCode: current,
      currentSummary: { parameterizedValues: [], explanation: "Existing generated question code.", assumptions: [], warnings: [], confidence: 1 },
      context: {
        contestId: topicId, quizId, title: input.quizTitle, questionId,
        ...(quiz.type === "competition-paper" ? { supportedLanguages: quiz.supportedLanguages } : {}),
        quizSharedCode: sharedCode,
        dynamicCodeConversation: true,
        dynamicConversationInstruction: matchStaticQuestionCommand.instruction,
        imagePaths: input.imagePaths,
        inlineConversionSkill: true,
        ...(input.sessionKey ? { sessionKey: input.sessionKey } : {}),
        ...(diagnostics.length ? { previousAttemptValidationFailures: diagnostics } : {}),
      },
      instructions: (diagnostics.length
        ? `${matchStaticQuestionCommand.name}\nThe current code was run with the original parameters and did not reproduce Static. Fix every difference listed in context.previousAttemptValidationFailures so the output equals Static character for character, including line breaks, blank lines, list markers, spaces and symbols.`
        : matchStaticQuestionCommand.name)
        + (input.optionsOnly ? "\nOnly make the answer options match Static: the English text in answer.choices and the Vietnamese text in answer.choices_vn. Do not change the question text, the explanation, the parameters, the correct answer or anything else. New versions need the Vietnamese text too: in questionGeneratorTs return QB.answer.extend(answer, { vi, otherChoiceVi }), where vi maps every option any version can show, or is a function of the option's value when options hold changing numbers, names or words. Write them only there, never in paramsGeneratorTs or originParamsTs, and give the original version no special case. Use the Vietnamese names of the story, and leave no separate English unit next to a Vietnamese text: write the unit into both texts with format and vi." : ""),
      provider: "cli",
    })
    if (fix.changes.some(change => !editableFields.has(change.field)))
      return { status: "failed", message: "The AI tried to change the dynamic parameters, so the dynamic version was not updated." }
    if (input.optionsOnly && fix.changes.some(change => change.field === "explanationGeneratorTs"))
      return { status: "failed", message: "The AI tried to change the explanation, so the dynamic version was not updated." }
    if (fix.changes.length) changed = true
    current = { ...current, ...Object.fromEntries(fix.changes.map(change => [change.field, change.source])) }
    diagnostics = await check(current)
    if (!diagnostics.length) break
    if (!fix.changes.length && attempt > 0) break
  }
  if (diagnostics.length)
    return { status: "failed", message: `After 3 AI attempts the dynamic version still does not reproduce Static: ${diagnostics.join(" ").slice(0, 600)}` }
  // Matching Static only proves the original numbers. The AI also solves a few random draws, so a generator that can
  // make impossible or two-answer puzzles is not marked as updated.
  // Added Vietnamese options change no puzzle, and the check above already looked at them in random versions.
  if (changed && !input.optionsOnly && questionHasDynamicParams(current)) {
    const defects = await spotCheckDynamicVariants({
      service: input.service, imagePaths: input.imagePaths, quizSharedCode: sharedCode,
      record: { ...record, answer: normalizeOtherChoiceAnswer(record.answer), advancedDynamic: current } as ContestQuizQuestionRecord,
      context: { contestId: topicId, quizId, title: input.quizTitle },
      validatePreview: input.validatePreview,
    })
    if (defects.length)
      return { status: "failed", message: `The generator makes invalid random variants, so its parameters need fixing: ${defects.join(" ").slice(0, 600)}` }
  }
  if (!changed) return { status: "already-matches" }
  return save(current, "Dynamic code updated by /match-static.")

  async function save(candidate: typeof dynamic, message: string): Promise<DynamicSyncOutcome> {
  const compiledJs = await compileDynamicQuestion({ ...record, advancedDynamic: candidate })
  return withQuizWriteLock(topicId, quizId, () => withGroupedContentV3(root, async () => {
    const latest = await loadContentV2Question(root, topicId, quizId, questionId)
    if (latest.type !== "competition-question" || !contentValuesEqual(latest.dynamic, dynamic)
      || !contentValuesEqual(latest.answer, (question as CompetitionQuestionV2).answer) || !contentValuesEqual(latest.explanation, (question as CompetitionQuestionV2).explanation))
      return { status: "failed" as const, message: "The question was edited while its dynamic version was being updated, so the update was not saved." }
    const topic = await loadContentV2Topic(root, topicId)
    await saveContentV2Question(root, topic, quiz, {
      ...latest,
      dynamic: { ...candidate, compiledJs, quizBuilderApiVersion: currentQuizBuilderApiVersion },
      dynamicValidation: { status: "passed" },
      ...(input.optionsOnly ? {} : { reviewStages: { static: false, dynamic: false } }),
    }, undefined, { keepReview: Boolean(input.optionsOnly) })
    return { status: "updated" as const, message }
  }))
  }
}
