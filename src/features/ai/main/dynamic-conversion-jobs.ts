import type { AiMigrationJob, ContestQuizQuestionRecord } from "../../../shared/domain/models.js"
import { withJobPanelNote } from "./question-panel-note.js"
import { loadAiSharedContext } from "./question-shared-context.js"
import { currentQuizBuilderApiVersion } from "../../../shared/domain/models.js"
import { isAiCliProviderPreference, type AiCliProviderPreference } from "../../../shared/domain/ai-cli-provider.js"
import { dynamicConversationCommands } from "../domain/conversation-commands.js"
import { canShuffleChoices } from "../../quiz-editor/domain/dynamic-variant-checks.js"
import { questionHasDynamicParams } from "../../quiz-editor/domain/question-dynamics.js"
import { normalizeOtherChoiceAnswer } from "../../quiz-editor/domain/question-other-choice.js"
import { contentValuesEqual } from "../../quiz-editor/domain/question-comparison.js"
import type { CompetitionQuestionV2, ContentV2Question } from "../../topics/domain/content-v2.js"
import { staticReviewSnapshot } from "../../topics/domain/static-review-history.js"
import { withGroupedContentV3 } from "../../topics/repository/content-source.js"
import { contentQuizDirectory, loadContentV2Question, loadContentV2Quiz, loadContentV2Topic, saveContentV2Question } from "../../topics/repository/content-v2-repository.js"
import { createJobTask, finishJobTask, startJobTask } from "../../jobs/main/job-task-tracker.js"
import { storedAiQuestionTasks } from "./ai-question-job-report.js"
import type { AiMigrationRuntime } from "./ai-migration-runner.js"
import { isAiServiceUnavailableError } from "./ai-service-availability.js"
import { answerVerificationQuizRoute, questionHasImages, questionImagePaths, questionRecord, quizQuestions, waitWhilePaused } from "./answer-verification-jobs.js"
import { compileDynamicQuestion } from "./dynamic-question-compiler.js"
import type { DynamicPreviewValidator } from "./dynamic-preview-validation.js"
import { staticExplanationGenerator } from "./dynamic-static-sync.js"
import { spotCheckDynamicVariants } from "./dynamic-variant-spot-check.js"
import { handOffRejected } from "./rejected-hand-off.js"
import { withQuizWriteLock } from "./quiz-write-lock.js"
import { withConversionQuestionLock } from "./dynamic-conversion-coordination.js"
import { plainMathSymbolsIn, plainMathSymbolsInCode } from "../../../shared/domain/styled-math-symbols.js"

export interface DynamicConversionTarget { topicId: string; quizId: string; title: string }

export interface DynamicConversionRequest {
  /** Folder label shown on the Jobs page. */
  title: string
  /** The V3 folder route the job was started from. */
  route: string
  provider: AiCliProviderPreference
  quizzes: DynamicConversionTarget[]
  /** When set, only these questions (topicId/quizId/questionId) are converted: a retry of the flagged and failed ones. */
  questions?: string[]
  /** Questions an earlier run of this job already handled (converted, kept or skipped); a retry never touches them. */
  skip?: string[]
  /** Quizzes converted at the same time, 1 to 4. Each quiz writes only its own folder, so they never share files. */
  quizConcurrency?: number
}

export interface DynamicConversionCounts {
  converted: number; alreadyDynamic: number; notPossible: number; failed: number; notReviewed: number
}

const idPattern = /^[a-z][a-z0-9_-]*$/
/** Panel notes this job writes start with this, so a later run can replace or clear them without touching a person's note. */
const notePrefix = "Convert to dynamic:"
/** AI attempts per question: one generation and up to two repairs. */
const maxAttempts = 3
/** Questions of one quiz converted at the same time. */
const questionConcurrency = 2
/** Quizzes converted at the same time when a request does not say. */
export const defaultQuizConcurrency = 2
const maxQuizConcurrency = 4

const generateCommand = dynamicConversationCommands.find(command => command.name === "/generate")!


export function parseDynamicConversionRequest(value: unknown): DynamicConversionRequest {
  const input = value && typeof value === "object" ? value as Record<string, unknown> : {}
  const quizzes = Array.isArray(input.quizzes) ? input.quizzes : []
  if (typeof input.title !== "string" || !input.title.trim() || typeof input.route !== "string"
    || !isAiCliProviderPreference(input.provider)
    || !quizzes.length || !quizzes.every(quiz => quiz && typeof quiz === "object"
      && idPattern.test(String((quiz as Record<string, unknown>).topicId))
      && idPattern.test(String((quiz as Record<string, unknown>).quizId))
      && typeof (quiz as Record<string, unknown>).title === "string"))
    throw new Error("Choose at least one quiz and a provider to convert to dynamic.")
  const unique = new Map<string, DynamicConversionTarget>()
  for (const quiz of quizzes as DynamicConversionTarget[])
    unique.set(`${quiz.topicId}/${quiz.quizId}`, { topicId: quiz.topicId, quizId: quiz.quizId, title: quiz.title.trim() || quiz.quizId })
  const questionKeys = (value: unknown) => Array.isArray(value)
    ? value.filter((key): key is string => typeof key === "string" && /^[a-z][a-z0-9_-]*\/[a-z][a-z0-9_-]*\/q\d+$/.test(key))
    : undefined
  const questions = questionKeys(input.questions)
  const skip = questionKeys(input.skip)
  return { title: input.title.trim(), route: input.route, provider: input.provider, quizzes: [...unique.values()],
    ...(questions?.length ? { questions } : {}), ...(skip?.length ? { skip } : {}),
    ...(typeof input.quizConcurrency === "number" && Number.isFinite(input.quizConcurrency)
      ? { quizConcurrency: Math.max(1, Math.min(maxQuizConcurrency, Math.trunc(input.quizConcurrency))) } : {}) }
}

export function dynamicConversionTaskId(target: Pick<DynamicConversionTarget, "topicId" | "quizId">) {
  return `convert-dynamic-${target.topicId}-${target.quizId}`
}

export function dynamicConversionContext(request: DynamicConversionRequest): Record<string, unknown> {
  return {
    convertDynamic: { title: request.title, route: request.route, provider: request.provider, ...(request.questions ? { questions: request.questions } : {}), ...(request.skip ? { skip: request.skip } : {}),
      ...(request.quizConcurrency ? { quizConcurrency: request.quizConcurrency } : {}) },
    convertTargets: request.quizzes,
    convertCounts: { converted: 0, alreadyDynamic: 0, notPossible: 0, failed: 0, notReviewed: 0 } satisfies DynamicConversionCounts,
    convertDone: [],
    convertRedo: [],
    jobTasks: request.quizzes.map(quiz => createJobTask(dynamicConversionTaskId(quiz), quiz.title)),
  }
}

export function storedDynamicConversionRequest(job: AiMigrationJob): DynamicConversionRequest {
  const settings = (job.context.convertDynamic ?? {}) as Record<string, unknown>
  return parseDynamicConversionRequest({ ...settings, quizzes: job.context.convertTargets })
}

/**
 * A retry reruns the quizzes the earlier run did not finish, and in finished quizzes only the questions it flagged or
 * failed, plus any it skipped as unreviewed. Questions it already converted are never generated again.
 */
export function dynamicConversionRetryRequest(job: AiMigrationJob): DynamicConversionRequest {
  const request = storedDynamicConversionRequest(job)
  const tasks = storedAiQuestionTasks(job)
  const finished = (quiz: DynamicConversionTarget) =>
    ["completed", "failed"].includes(tasks.find(task => task.id === dynamicConversionTaskId(quiz))?.status ?? "")
  const prefix = (quiz: DynamicConversionTarget) => `${quiz.topicId}/${quiz.quizId}/`
  // Runs from before convertRedo existed only list them in each quiz task's details.
  const fromDetails = request.quizzes.flatMap(quiz => (tasks.find(task => task.id === dynamicConversionTaskId(quiz))?.details ?? [])
    .flatMap(detail => /^(q\d+) (?:flagged|failed): /.exec(detail)?.[1] ?? []).map(id => `${prefix(quiz)}${id}`))
  const fullRerun = (quiz: DynamicConversionTarget) => finished(quiz)
    && skippedUnreviewed(tasks.find(task => task.id === dynamicConversionTaskId(quiz))?.details ?? [])
  const redo = [...new Set([...(Array.isArray(job.context.convertRedo) ? job.context.convertRedo.map(String) : []), ...fromDetails])]
    .filter(key => request.quizzes.some(quiz => finished(quiz) && key.startsWith(prefix(quiz))))
  // Everything this run or an earlier run of it already handled is skipped, except what it flagged or failed. That keeps
  // converted questions that are still waiting for review exactly as they are, also in quizzes the run did not finish.
  const done = Array.isArray(job.context.convertDone) ? job.context.convertDone.map(String) : []
  const skip = [...new Set([...(request.skip ?? []), ...done])].filter(key => !redo.includes(key))
  // A quiz that skipped unreviewed questions (they may be reviewed now) runs in full minus the skip list, so its redo
  // keys are left out of the question list, which would otherwise limit the quiz to them.
  const listed = redo.filter(key => !request.quizzes.some(quiz => fullRerun(quiz) && key.startsWith(prefix(quiz))))
  const quizzes = request.quizzes.filter(quiz => !finished(quiz) || fullRerun(quiz) || redo.some(key => key.startsWith(prefix(quiz))))
  return { title: request.title, route: request.route, provider: request.provider, quizzes: quizzes.length ? quizzes : request.quizzes,
    ...(request.quizConcurrency ? { quizConcurrency: request.quizConcurrency } : {}),
    ...(listed.length ? { questions: listed } : {}), ...(skip.length ? { skip } : {}) }
}

/** True when a finished run left flagged or failed questions that a retry would redo. */
export function hasDynamicConversionRedo(job: AiMigrationJob) {
  return (Array.isArray(job.context.convertRedo) && job.context.convertRedo.length > 0)
    || storedAiQuestionTasks(job).some(task => task.details.some(detail => /^q\d+ (?:flagged|failed): /.test(detail))
      || (["completed", "failed"].includes(task.status) && skippedUnreviewed(task.details)))
}

export function dynamicConversionCounts(job: AiMigrationJob): DynamicConversionCounts {
  const stored = (job.context.convertCounts ?? {}) as Partial<DynamicConversionCounts>
  const counts: DynamicConversionCounts = { converted: 0, alreadyDynamic: 0, notPossible: 0, failed: 0, notReviewed: 0 }
  for (const key of Object.keys(counts) as Array<keyof DynamicConversionCounts>)
    counts[key] = Number(stored[key]) || 0
  job.context.convertCounts = counts
  return counts
}

function isCompetitionStatic(question: ContentV2Question): question is CompetitionQuestionV2 {
  if (question.type !== "competition-question" || question.src || question.authoringMode === "reference" || question.kind === "context") return false
  const answer = question.answer as Record<string, unknown> | undefined
  return Boolean(answer && typeof answer === "object" && !Array.isArray(answer))
}

/**
 * Only questions whose Static version a person has reviewed are converted. A person's review wins over a leftover PDF
 * import note ("Source transcription needs review"), which stays on a question after it is reviewed.
 */
function isReviewedStatic(question: CompetitionQuestionV2) {
  return question.reviewStages?.static ?? question.status === "reviewed"
}

/** A finished quiz whose summary says it skipped unreviewed questions; they may have been reviewed since. */
const skippedUnreviewed = (details: string[]) => /not reviewed/.test(details[0] ?? "")

type DynamicCode = NonNullable<CompetitionQuestionV2["dynamic"]>
type SourceCode = Pick<DynamicCode, "paramsGeneratorTs" | "questionGeneratorTs" | "originParamsTs" | "explanationGeneratorTs">

/** A dynamic version without parameters that always shows the Static question. */
function fixedTemplate(record: ContestQuizQuestionRecord): SourceCode {
  const { question_no, category, text_en, text_vn, image_datas, answer } = record
  return {
    paramsGeneratorTs: "() => ({})",
    originParamsTs: "{}",
    questionGeneratorTs: `() => (${JSON.stringify({ question_no, category, text_en, text_vn, image_datas, answer })})`,
    explanationGeneratorTs: staticExplanationGenerator((record.explanation ?? {}) as { en?: string; vi?: string }),
  }
}

const dynamicSourceFields = ["paramsGeneratorTs", "questionGeneratorTs", "originParamsTs", "explanationGeneratorTs"] as const

function sourceOf(code: DynamicCode): SourceCode {
  const { paramsGeneratorTs, questionGeneratorTs, originParamsTs, explanationGeneratorTs } = code
  return { paramsGeneratorTs, questionGeneratorTs, originParamsTs, explanationGeneratorTs }
}

/**
 * The random-draw check is only as good as the AI solver. Before trusting its complaints, the solver solves the
 * reviewed Static question itself; if it cannot get the reviewed answer there (it misreads the picture, say), its
 * verdicts on the random draws are not evidence of a broken generator.
 */
async function solverSolvesStatic(runtime: AiMigrationRuntime, record: ContestQuizQuestionRecord, imagePaths: string[], sharedContext: unknown) {
  try {
    const [defect] = await runtime.service.checkQuestionAnswers({ questions: [record], imagePaths, sharedContext })
    return !defect.trim()
  } catch (cause) {
    if (isAiServiceUnavailableError(cause)) throw cause
    return false
  }
}

/** Asked once when the AI keeps a question fixed although its choices can still change places. */
export const shuffleChoicesInstruction = `${generateCommand.name} You kept this question fixed, but its choices can still change places. Keep the text, pictures, values and explanation as in Static and vary only the order of the choices: build the answer in paramsGeneratorTs with QB.answer.choice, build the Static order in originParamsTs with QB.answer.fixedChoice, and read every choice letter in the explanation from the answer parameter. A catch-all option such as "None of the above" stays last, also when it is correct. Return no changes only when the text, the picture or the explanation depends on the order or letters of the choices, and say where.`

/** Styled maths characters (𝑨, 𝟕) become normal ones, so that the dynamic code has none to reproduce. */
const withPlainSymbols = (question: CompetitionQuestionV2): CompetitionQuestionV2 => ({
  ...question, text: plainMathSymbolsIn(question.text), answer: plainMathSymbolsIn(question.answer),
  ...(question.explanation === undefined ? {} : { explanation: plainMathSymbolsIn(question.explanation) }),
})

const plainCode = <T extends Partial<SourceCode>>(code: T): T => ({ ...code, ...Object.fromEntries(dynamicSourceFields
  .flatMap(field => typeof code[field] === "string" ? [[field, plainMathSymbolsInCode(code[field]!)]] : [])) })

type Outcome =
  | { status: "converted"; message?: string }
  | { status: "already-dynamic" | "not-reviewed" | "cancelled" | "handled-by-other-job" }
  | { status: "not-possible" | "failed"; message: string }

/**
 * Same check the PDF import and dynamic sync use: the original parameters must reproduce Static exactly, question and
 * both explanations, and many random draws must give valid questions with exactly one correct answer.
 */
async function matchesStatic(validatePreview: DynamicPreviewValidator, record: ContestQuizQuestionRecord, code: SourceCode, sharedCode: string, requireMovingAnswer = false) {
  const previewRecord = { ...record, answer: normalizeOtherChoiceAnswer(record.answer), authoringMode: "advanced-dynamic", advancedDynamic: code } as ContestQuizQuestionRecord
  const [content, explanation] = await Promise.all([
    validatePreview({ record: previewRecord, quizSharedCode: sharedCode, requireExactOrigin: true, requireMovingAnswer }),
    validatePreview({ record: previewRecord, quizSharedCode: sharedCode, matchStaticExplanation: true }),
  ])
  return [...(content.status === "error" ? content.diagnostics : []), ...(explanation.status === "error" ? explanation.diagnostics : [])]
}

/** Writes or clears this job's note in the question's Dynamic panel, leaving a person's own note in place. */
export const withConversionNote = (question: CompetitionQuestionV2, note: string | undefined) =>
  withJobPanelNote(question, "dynamic", notePrefix, note)

function shortReason(text: string | undefined, fallback: string) {
  const reason = (text ?? "").replace(/\s+/g, " ").replace(/^No changes (?:were|have been) (?:applied|made)\.\s*/i, "").trim()
  return (reason || fallback).slice(0, 500)
}

async function convertQuestion(
  root: string,
  target: DynamicConversionTarget,
  questionId: string,
  runtime: AiMigrationRuntime,
  validatePreview: DynamicPreviewValidator,
  workerIndex: number,
): Promise<Outcome> {
  const [stored, quiz] = await withGroupedContentV3(root, () => Promise.all([
    loadContentV2Question(root, target.topicId, target.quizId, questionId), loadContentV2Quiz(root, target.topicId, target.quizId),
  ]))
  if (!isCompetitionStatic(stored) || !isReviewedStatic(stored)) return { status: "not-reviewed" }
  const sharedCode = quiz.sharedCode ?? ""
  // A reviewed, genuinely parameterized version that still reproduces Static is kept as it is.
  if (stored.dynamic && questionHasDynamicParams(stored.dynamic) && (stored.reviewStages?.dynamic ?? stored.status === "reviewed")
    && !(await matchesStatic(validatePreview, questionRecord(stored) as ContestQuizQuestionRecord, sourceOf(stored.dynamic), sharedCode)).length)
    return { status: "already-dynamic" }
  const before = withPlainSymbols(stored)
  const record = questionRecord(before) as ContestQuizQuestionRecord
  if (runtime.cancelled) return { status: "cancelled" }
  const [imagePaths, quizDirectory, sharedContext] = await withGroupedContentV3(root, async () => {
    const quizDirectory = contentQuizDirectory(root, target.topicId, target.quizId)
    const sharedContext = await loadAiSharedContext(quizDirectory, before)
    return [await questionImagePaths(root, target, record, sharedContext), quizDirectory, sharedContext] as const
  })
  const hasImages = questionHasImages(record)
  const context = {
    contestId: target.topicId, quizId: target.quizId, title: target.title, questionId,
    ...(sharedContext ? { sharedContext } : {}),
    ...(quiz.type === "competition-paper" ? { supportedLanguages: quiz.supportedLanguages } : {}),
    quizSharedCode: sharedCode,
    quizDirectory,
    dynamicCodeConversation: true,
    dynamicConversationInstruction: generateCommand.instruction,
    imagePaths,
    inlineConversionSkill: true,
    sessionKey: `convert-dynamic:${target.topicId}/${target.quizId}:${workerIndex}`,
  }
  const baseline: SourceCode = before.dynamic ? plainCode(sourceOf(before.dynamic)) : fixedTemplate(record)
  let current = baseline
  let diagnostics: string[] = []
  let reply = ""
  let parameterized = false
  let solverTrusted: boolean | undefined
  let solverNote = ""
  let askedToShuffle = false
  try {
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      await waitWhilePaused(runtime)
      if (runtime.cancelled) return { status: "cancelled" }
      const fix = await runtime.service.fixDynamicQuestion({
        originalQuestion: record,
        currentCode: current,
        currentSummary: { parameterizedValues: [], explanation: "Static question to convert.", assumptions: [], warnings: [], confidence: 1 },
        context: { ...context, ...(diagnostics.length ? { previousAttemptValidationFailures: diagnostics } : {}) },
        instructions: askedToShuffle && !diagnostics.length
          ? shuffleChoicesInstruction
          : attempt === 0
          ? generateCommand.name
          : `${generateCommand.name} The current code is your previous attempt. It was run and failed the checks listed in context.previousAttemptValidationFailures. Fix every one of them: with the original parameters the output must equal Static character for character, including line breaks, blank lines, list markers, spaces and symbols, and every random draw must be valid with exactly one correct answer. Keep the question truly dynamic.`,
        provider: "cli",
      })
      if (runtime.cancelled) return { status: "cancelled" }
      reply = fix.explanation ?? ""
      // No code means the AI judged that the question cannot vary, or, after a failed attempt, that it gave up.
      // The choice order can usually still vary, so that is asked for once before the question is kept fixed.
      const askForShuffle = !askedToShuffle && !diagnostics.length && canShuffleChoices(record.answer)
      if (!fix.changes.length) {
        if (!askForShuffle) break
        askedToShuffle = true
        continue
      }
      const candidate = plainCode({ ...current, ...Object.fromEntries(fix.changes.map(change => [change.field, change.source])) })
      if (diagnostics.length && contentValuesEqual(candidate, current)) break
      current = candidate
      parameterized = questionHasDynamicParams(current)
      if (!parameterized) {
        if (!askForShuffle) break
        askedToShuffle = true
        continue
      }
      diagnostics = await matchesStatic(validatePreview, record, current, sharedCode, true)
      if (diagnostics.length) continue
      // Matching Static only proves the original numbers, so the AI also solves a few random draws.
      diagnostics = await spotCheckDynamicVariants({
        service: runtime.service, validatePreview, imagePaths, quizSharedCode: sharedCode,
        record: { ...record, answer: normalizeOtherChoiceAnswer(record.answer), authoringMode: "advanced-dynamic", advancedDynamic: current } as ContestQuizQuestionRecord,
        context: { contestId: target.topicId, quizId: target.quizId, title: target.title, ...(sharedContext ? { sharedContext } : {}) },
      })
      if (diagnostics.length && solverTrusted === undefined)
        solverTrusted = await solverSolvesStatic(runtime, record, imagePaths, sharedContext)
      if (diagnostics.length && solverTrusted === false) {
        solverNote = "The AI solver could not solve the reviewed Static version from its picture either, so random draws were checked only by the automatic validator. Check a few draws when you review."
        diagnostics = []
      }
      if (!diagnostics.length) break
    }
  } catch (cause) {
    if (runtime.cancelled) return { status: "cancelled" }
    if (isAiServiceUnavailableError(cause)) throw cause
    diagnostics = [cause instanceof Error ? cause.message : String(cause)]
    parameterized = false
    reply = ""
  }
  if (runtime.cancelled) return { status: "cancelled" }
  const converted = parameterized && !diagnostics.length
  let note: string | undefined
  let save: SourceCode | undefined
  let result: Outcome
  if (converted) {
    save = current
    result = { status: "converted", message: [shortReason(reply, ""), solverNote].filter(Boolean).join(" ") || undefined }
  } else if (!parameterized && !diagnostics.length) {
    note = `Kept as a fixed question. ${shortReason(reply, hasImages ? "The images carry values the answer depends on." : "The AI found no safe way to vary it.")}`
    result = { status: "not-possible", message: note }
  } else {
    note = `Could not generate a dynamic version that reproduces Static. ${shortReason(diagnostics.join(" "), "Validation failed.")}`
    result = { status: "failed", message: note }
  }
  // A question that had no dynamic version still gets the fixed Static template, when it checks out.
  if (!save && !before.dynamic && !(await matchesStatic(validatePreview, record, baseline, sharedCode)).length) save = baseline
  // Code that runs but failed a check goes to the question's AI conversation, where a person can still take it.
  const refused = result.status === "failed" && parameterized && !contentValuesEqual(current, baseline)
  await handOffRejected(runtime, root, target, questionId, { operation: "fix", instructions: generateCommand.name,
    question: { ...record, authoringMode: "advanced-dynamic", advancedDynamic: before.dynamic ?? save ?? baseline } as ContestQuizQuestionRecord,
    ...(refused ? { outcome: {
      draftStatus: "pending" as const,
      previewConflicts: ["The proposal failed validation:", ...diagnostics],
      result: { changes: dynamicSourceFields.filter(field => current[field] !== baseline[field]).map(field => ({ field, source: current[field], reason: "" })),
        staticQuestionChanges: [], explanation: reply, warnings: [], model: "", request: { administratorInstructions: generateCommand.name },
        summary: { parameterizedValues: [], explanation: reply, assumptions: [], warnings: [], confidence: 0 },
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0 } },
    } } : {}) })
  const compiledJs = save ? await compileDynamicQuestion({ ...record, authoringMode: "advanced-dynamic", advancedDynamic: save }) : undefined
  return withQuizWriteLock(target.topicId, target.quizId, () => withGroupedContentV3(root, async () => {
    const latest = await loadContentV2Question(root, target.topicId, target.quizId, questionId)
    if (!isCompetitionStatic(latest) || !contentValuesEqual(staticReviewSnapshot(stored), staticReviewSnapshot(latest))
      || !contentValuesEqual(latest.dynamic, stored.dynamic))
      return { status: "failed" as const, message: "The question was edited during the conversion, so nothing was saved." }
    const noted = withConversionNote(latest, note)
    if (!save && noted.aiInstruction === latest.aiInstruction) return result
    const topic = await loadContentV2Topic(root, target.topicId)
    await saveContentV2Question(root, topic, quiz, {
      ...latest,
      ...noted,
      ...(save ? { text: before.text, answer: before.answer, ...(before.explanation === undefined ? {} : { explanation: before.explanation }) } : {}),
      ...(save ? {
        authoringMode: "advanced-dynamic" as const,
        dynamic: { ...save, compiledJs, quizBuilderApiVersion: currentQuizBuilderApiVersion },
        dynamicValidation: { status: "passed" as const },
        // Static stays reviewed; the new dynamic version needs a person's review.
        status: latest.status === "reviewed" ? "pending" as const : latest.status,
        reviewStages: { static: true, dynamic: false },
      } : {}),
    })
    return result
  }))
}

/** Points every finished quiz task's Open button at the quiz. */
export async function refreshDynamicConversionRoutes(job: AiMigrationJob, root: string) {
  const tasks = storedAiQuestionTasks(job)
  for (const target of storedDynamicConversionRequest(job).quizzes) {
    const task = tasks.find(item => item.id === dynamicConversionTaskId(target))
    if (task && ["completed", "failed"].includes(task.status))
      task.resultRoute = await answerVerificationQuizRoute(root, target).catch(() => task.resultRoute)
  }
}

function byQuestionNumber(left: string, right: string) {
  return Number(left.match(/^q(\d+)/)?.[1] ?? 0) - Number(right.match(/^q(\d+)/)?.[1] ?? 0)
}

/**
 * Converts every reviewed Static question of the chosen quizzes to a truly dynamic one, one quiz task at a time with a
 * couple of questions in parallel. Finished questions are remembered, so a paused, restarted or resumed job goes on
 * where it stopped.
 */
export async function runDynamicConversion(
  job: AiMigrationJob,
  runtime: AiMigrationRuntime,
  root: string,
  persist: () => Promise<void>,
  validatePreview?: DynamicPreviewValidator,
  handledByOtherJob?: (questionKey: string) => boolean,
) {
  if (!validatePreview) throw new Error("Dynamic preview validation is unavailable. Reopen GetGo Tools and retry.")
  const request = storedDynamicConversionRequest(job)
  const counts = dynamicConversionCounts(job)
  const done = new Set(Array.isArray(job.context.convertDone) ? job.context.convertDone.map(String) : [])
  const tasks = storedAiQuestionTasks(job)
  let persistQueue: Promise<void> = Promise.resolve()
  const persistSerially = () => (persistQueue = persistQueue.catch(() => undefined).then(persist))
  // Quizzes named in request.questions convert only those questions; the others convert every reviewed question.
  const only = new Set(request.questions ?? [])
  const skipped = new Set(request.skip ?? [])
  const limited = (target: DynamicConversionTarget) => [...only].some(key => key.startsWith(`${target.topicId}/${target.quizId}/`))
  const redo = new Set(Array.isArray(job.context.convertRedo) ? job.context.convertRedo.map(String) : [])
  const selectable = (target: DynamicConversionTarget, questions: ContentV2Question[]) => questions.filter((question): question is CompetitionQuestionV2 => {
    const key = `${target.topicId}/${target.quizId}/${question.id}`
    return isCompetitionStatic(question) && isReviewedStatic(question) && !skipped.has(key) && (!limited(target) || only.has(key))
  })
  await refreshDynamicConversionRoutes(job, root)
  for (const target of request.quizzes) {
    const task = tasks.find(item => item.id === dynamicConversionTaskId(target))
    if (!task || task.status !== "pending" || task.total !== undefined) continue
    const questions = await withGroupedContentV3(root, () => quizQuestions(root, target)).catch(() => undefined)
    if (questions) task.total = selectable(target, questions).length
  }
  await persistSerially()
  // Several quizzes run at once, each with its own question workers. A quiz only writes inside its own folder (under
  // its quiz write lock), so parallel quizzes never touch the same file.
  const activeQuestions = new Map<string, { title: string; ids: Set<string> }>()
  const showActive = () => {
    job.currentQuestion = [...activeQuestions.values()]
      .map(({ title, ids }) => ids.size ? `${title} · ${[...ids].join(", ")}` : title).join(" | ") || undefined
  }
  let jobStopped = false
  const quizQueue = request.quizzes.filter(target =>
    tasks.find(item => item.id === dynamicConversionTaskId(target))?.status === "pending")
  const convertQuiz = async (target: DynamicConversionTarget) => {
    const task = tasks.find(item => item.id === dynamicConversionTaskId(target))
    if (!task || task.status !== "pending") return
    startJobTask(task)
    const active = new Set<string>()
    activeQuestions.set(dynamicConversionTaskId(target), { title: target.title, ids: active })
    showActive()
    await persistSerially()
    try {
    let questions: ContentV2Question[]
    try {
      questions = await withGroupedContentV3(root, () => quizQuestions(root, target))
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      job.errors.push({ questionNo: target.title, message })
      finishJobTask(task, "failed", [message])
      await persistSerially()
      return
    }
    const selected = selectable(target, questions)
    const unreviewed = limited(target) ? 0 : questions.filter(question => isCompetitionStatic(question) && !isReviewedStatic(question)).length
    task.total = selected.length
    const keyOf = (id: string) => `${target.topicId}/${target.quizId}/${id}`
    task.completed = selected.filter(question => done.has(keyOf(question.id))).length
    const details = task.details.filter(detail => !/^\d+ converted · /.test(detail))
    const tally = { converted: 0, alreadyDynamic: 0, notPossible: 0, failed: 0 }
    const pending = selected.filter(question => !done.has(keyOf(question.id)))
    let next = 0
    let stopped = false
    const processQuestion = async (question: CompetitionQuestionV2, workerIndex: number) => {
      const questionKey = keyOf(question.id)
      return withConversionQuestionLock(root, questionKey, async () => {
        if (runtime.cancelled || runtime.paused || stopped || jobStopped) return false
        active.add(question.id)
        showActive()
        let outcome: Outcome
        try {
          await persistSerially()
          outcome = handledByOtherJob?.(questionKey)
            ? { status: "handled-by-other-job" }
            : await convertQuestion(root, target, question.id, runtime, validatePreview, workerIndex)
        } catch (cause) {
          if (runtime.cancelled) return false
          if (isAiServiceUnavailableError(cause)) throw cause
          outcome = { status: "failed", message: cause instanceof Error ? cause.message : String(cause) }
        } finally {
          active.delete(question.id)
          showActive()
        }
        if (outcome.status === "cancelled") return false
        if (outcome.status === "handled-by-other-job")
          details.push(`${question.id} already handled by an overlapping conversion job.`)
        if (outcome.status === "converted") {
          counts.converted += 1; tally.converted += 1
          details.push(`${question.id} converted${outcome.message ? `: ${outcome.message}` : "."}`)
        }
        if (outcome.status === "already-dynamic") { counts.alreadyDynamic += 1; tally.alreadyDynamic += 1 }
        if (outcome.status === "not-reviewed") counts.notReviewed += 1
        if (outcome.status === "not-possible") {
          counts.notPossible += 1; tally.notPossible += 1
          details.push(`${question.id} flagged: ${outcome.message}`)
          redo.add(questionKey)
        }
        if (outcome.status === "failed") {
          counts.failed += 1; tally.failed += 1
          details.push(`${question.id} failed: ${outcome.message}`)
          redo.add(questionKey)
          job.errors.push({ questionNo: `${target.title} · ${question.id}`, message: outcome.message })
        }
        details.sort(byQuestionNumber)
        done.add(questionKey)
        job.context.convertDone = [...done]
        job.context.convertRedo = [...redo]
        task.completed = (task.completed ?? 0) + 1
        task.details = details
        await persistSerially()
        return true
      })
    }
    const worker = async (workerIndex: number) => {
      while (!stopped && !jobStopped && next < pending.length) {
        await waitWhilePaused(runtime)
        if (runtime.cancelled || stopped || jobStopped || next >= pending.length) return
        const question = pending[next++]
        while (!(await processQuestion(question, workerIndex))) {
          if (runtime.cancelled || stopped || jobStopped) return
          await waitWhilePaused(runtime)
        }
      }
    }
    const results = await Promise.allSettled(Array.from({ length: Math.min(questionConcurrency, pending.length) },
      (_, index) => worker(index).catch(cause => { stopped = true; throw cause })))
    await persistQueue
    const rejected = results.find((result): result is PromiseRejectedResult => result.status === "rejected")
    if (rejected) throw rejected.reason
    if (stopped || jobStopped || runtime.cancelled) return
    counts.notReviewed += unreviewed
    const failed = details.some(detail => / failed: /.test(detail))
    task.resultRoute = await answerVerificationQuizRoute(root, target).catch(() => undefined)
    finishJobTask(task, failed ? "failed" : "completed", [
      selected.length
        ? `${tally.converted} converted · ${tally.alreadyDynamic} already dynamic · ${tally.notPossible} flagged · ${tally.failed} failed${unreviewed ? ` · ${unreviewed} not reviewed, skipped` : ""}`
        : unreviewed ? `No reviewed static questions (${unreviewed} not reviewed).` : "No questions to convert.",
      ...details,
    ])
    await persistSerially()
    } finally {
      activeQuestions.delete(dynamicConversionTaskId(target))
      showActive()
    }
  }
  const quizWorker = async () => {
    while (!jobStopped && quizQueue.length) {
      await waitWhilePaused(runtime)
      if (runtime.cancelled) { jobStopped = true; return }
      await convertQuiz(quizQueue.shift()!)
    }
  }
  const concurrency = Math.min(request.quizConcurrency ?? defaultQuizConcurrency, Math.max(1, quizQueue.length))
  // An unavailable AI service in one quiz stops the others from starting new questions; the job then pauses as before.
  const results = await Promise.allSettled(Array.from({ length: concurrency },
    () => quizWorker().catch(cause => { jobStopped = true; throw cause })))
  await persistQueue
  const rejected = results.find((result): result is PromiseRejectedResult => result.status === "rejected")
  if (rejected) throw rejected.reason
}
