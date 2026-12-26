import { promises as fs } from "node:fs"
import { loadAiSharedContext, sharedContextImageReferences, type AiSharedContext } from "./question-shared-context.js"
import path from "node:path"
import type { AiMigrationJob, ContestQuizQuestionRecord, QuizQuestionRecord } from "../../../shared/domain/models.js"
import { isAiCliProviderPreference, type AiCliProviderPreference } from "../../../shared/domain/ai-cli-provider.js"
import { verifyStaticAnswerCommand } from "../domain/conversation-commands.js"
import { applyAiAnswer } from "../../quiz-editor/domain/apply-ai-answer.js"
import { questionContainsImages } from "../../quiz-editor/domain/question-images.js"
import { contentValuesEqual } from "../../quiz-editor/domain/question-comparison.js"
import { inlineImageAssetReferences } from "../../../shared/domain/inline-image-asset.js"
import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js"
import type { CompetitionQuestionV2, ContentV2Question } from "../../topics/domain/content-v2.js"
import { staticReviewSnapshot } from "../../topics/domain/static-review-history.js"
import { groupedQuizQuestionsRoute, withGroupedContentV3 } from "../../topics/repository/content-source.js"
import {
  contentQuizDirectory, contentTopicDirectory, loadContentV2Question, loadContentV2Quiz, loadContentV2Topic, saveContentV2Question,
} from "../../topics/repository/content-v2-repository.js"
import { createJobTask, finishJobTask, startJobTask } from "../../jobs/main/job-task-tracker.js"
import { storedAiQuestionTasks } from "./ai-question-job-report.js"
import type { AiMigrationRuntime } from "./ai-migration-runner.js"
import { isAiServiceUnavailableError } from "./ai-service-availability.js"
import type { DynamicPreviewValidator } from "./dynamic-preview-validation.js"
import { syncDynamicWithStatic } from "./dynamic-static-sync.js"
import { handOffRejected } from "./rejected-hand-off.js"
import { withQuizWriteLock } from "./quiz-write-lock.js"

/** Which questions a folder answer check covers. */
export type AnswerVerificationScope = "all" | "images"

export interface AnswerVerificationTarget { topicId: string; quizId: string; title: string }

export interface AnswerVerificationRequest {
  /** Folder label shown on the Jobs page. */
  title: string
  /** The V3 folder route the job was started from. */
  route: string
  provider: AiCliProviderPreference
  scope: AnswerVerificationScope
  quizzes: AnswerVerificationTarget[]
}

export interface AnswerVerificationCounts { checked: number; verified: number; fixed: number; needsReview: number; restyled: number; dynamicUpdated: number; failed: number; skipped: number }

const idPattern = /^[a-z][a-z0-9_-]*$/

export function parseAnswerVerificationRequest(value: unknown): AnswerVerificationRequest {
  const input = value && typeof value === "object" ? value as Record<string, unknown> : {}
  const quizzes = Array.isArray(input.quizzes) ? input.quizzes : []
  if (typeof input.title !== "string" || !input.title.trim() || typeof input.route !== "string"
    || !isAiCliProviderPreference(input.provider) || !(input.scope === "all" || input.scope === "images")
    || !quizzes.length || !quizzes.every(quiz => quiz && typeof quiz === "object"
      && idPattern.test(String((quiz as Record<string, unknown>).topicId))
      && idPattern.test(String((quiz as Record<string, unknown>).quizId))
      && typeof (quiz as Record<string, unknown>).title === "string"))
    throw new Error("Choose at least one quiz, a provider and a question scope to verify answers.")
  const unique = new Map<string, AnswerVerificationTarget>()
  for (const quiz of quizzes as AnswerVerificationTarget[])
    unique.set(`${quiz.topicId}/${quiz.quizId}`, { topicId: quiz.topicId, quizId: quiz.quizId, title: quiz.title.trim() || quiz.quizId })
  return { title: input.title.trim(), route: input.route, provider: input.provider, scope: input.scope, quizzes: [...unique.values()] }
}

export function answerVerificationTaskId(target: Pick<AnswerVerificationTarget, "topicId" | "quizId">) {
  return `verify-${target.topicId}-${target.quizId}`
}

/**
 * Opens the quiz's questions from a finished task on the job page. V3 routes name the topic by its folder path
 * under content-v3 (such as IKMC/ikmc-main-benjamin), not by its ID.
 */
export async function answerVerificationQuizRoute(root: string, target: Pick<AnswerVerificationTarget, "topicId" | "quizId">) {
  return withGroupedContentV3(root, async () =>
    groupedQuizQuestionsRoute(root, contentTopicDirectory(root, target.topicId), target.quizId))
}

export function answerVerificationContext(request: AnswerVerificationRequest): Record<string, unknown> {
  return {
    verifyAnswers: { title: request.title, route: request.route, provider: request.provider, scope: request.scope },
    verifyTargets: request.quizzes,
    verifyCounts: { checked: 0, verified: 0, fixed: 0, needsReview: 0, restyled: 0, dynamicUpdated: 0, failed: 0, skipped: 0 } satisfies AnswerVerificationCounts,
    verifyDone: [],
    jobTasks: request.quizzes.map(quiz => createJobTask(answerVerificationTaskId(quiz), quiz.title)),
  }
}

export function storedAnswerVerificationRequest(job: AiMigrationJob): AnswerVerificationRequest {
  const settings = (job.context.verifyAnswers ?? {}) as Record<string, unknown>
  return parseAnswerVerificationRequest({ ...settings, quizzes: job.context.verifyTargets })
}

export function answerVerificationCounts(job: AiMigrationJob): AnswerVerificationCounts {
  const stored = (job.context.verifyCounts ?? {}) as Partial<AnswerVerificationCounts>
  const counts = { checked: 0, verified: 0, fixed: 0, needsReview: 0, restyled: 0, dynamicUpdated: 0, failed: 0, skipped: 0 }
  for (const key of Object.keys(counts) as Array<keyof AnswerVerificationCounts>)
    counts[key] = Number(stored[key]) || 0
  job.context.verifyCounts = counts
  return counts
}

/** True when the question body, its wording or any answer choice shows an image. */
export function questionHasImages(question: Pick<QuizQuestionRecord, "image_datas" | "answer" | "text_en" | "text_vn">) {
  if (questionContainsImages(question as Record<string, unknown>)) return true
  const strings: string[] = []
  const collect = (value: unknown) => {
    if (typeof value === "string") strings.push(value)
    else if (Array.isArray(value)) value.forEach(collect)
    else if (value && typeof value === "object") Object.values(value).forEach(collect)
  }
  collect([question.text_en, question.text_vn, (question.answer as { choices?: unknown } | undefined)?.choices])
  return strings.some(text => inlineImageAssetReferences(text).length > 0)
}

export function questionRecord(question: CompetitionQuestionV2): QuizQuestionRecord {
  const match = question.id.match(/^q(\d+)$/i)
  return {
    question_no: Number(match?.[1] ?? question.order + 1),
    category: question.category,
    text_en: question.text.en,
    text_vn: question.text.vi,
    image_datas: question.assets,
    answer: question.answer,
    explanation: question.explanation,
    ...(question.solutions === undefined ? {} : { solutions: question.solutions }),
    ...(question.aiInstruction ? { aiInstruction: question.aiInstruction } : {}),
  } as QuizQuestionRecord
}

function isCheckable(question: ContentV2Question): question is CompetitionQuestionV2 {
  // A context question has no answer to check; its text reaches the questions that use it instead.
  if (question.type !== "competition-question" || question.src || question.kind === "context") return false
  const answer = question.answer as Record<string, unknown> | undefined
  // An image answer is a drawing that a parent reviews, so there is no value to check.
  return Boolean(answer && typeof answer === "object" && !Array.isArray(answer) && answer.type !== "image")
}

export async function quizQuestions(root: string, target: AnswerVerificationTarget) {
  const directory = path.join(contentQuizDirectory(root, target.topicId, target.quizId), "questions")
  const names = (await fs.readdir(directory).catch(() => [] as string[])).filter(name => name.endsWith(".json"))
  const questions = await Promise.all(names.map(name => loadContentV2Question(root, target.topicId, target.quizId, name.slice(0, -5))))
  return questions.sort((left, right) => left.order - right.order)
}

export async function questionImagePaths(root: string, target: AnswerVerificationTarget, record: QuizQuestionRecord, sharedContext?: AiSharedContext) {
  const references: string[] = []
  const collect = (value: unknown) => {
    if (typeof value === "string") {
      if (value.startsWith("asset:")) references.push(value)
      else references.push(...inlineImageAssetReferences(value))
    } else if (Array.isArray(value)) value.forEach(collect)
    else if (value && typeof value === "object") Object.values(value).forEach(collect)
  }
  collect([record.image_datas, record.text_en, record.text_vn, (record.answer as { choices?: unknown } | undefined)?.choices])
  // The shared context's images are part of the question too.
  references.push(...sharedContextImageReferences(sharedContext))
  const directories = [
    path.join(contentQuizDirectory(root, target.topicId, target.quizId), "assets"),
    path.join(contentTopicDirectory(root, target.topicId), "assets"),
  ]
  const resolved: string[] = []
  for (const reference of new Set(references)) {
    const relative = imageAssetPath(reference)
    if (!relative || path.isAbsolute(relative) || relative.split(/[\\/]/).includes(".."))
      throw new Error(`Invalid question image reference: ${reference}`)
    const candidates = directories.map(directory => path.resolve(directory, relative))
    const found = await Promise.all(candidates.map(candidate => fs.access(candidate).then(() => candidate, () => null)))
    const image = found.find((candidate): candidate is string => Boolean(candidate))
    if (!image) throw new Error(`Question image was not found: ${reference}`)
    resolved.push(image)
  }
  return [...new Set(resolved)]
}

type QuestionOutcome = { status: "verified" | "fixed" | "restyled" | "needs_review" | "skipped" | "failed" | "cancelled"; message?: string; dynamic?: string }

export async function verifyQuestion(
  root: string,
  target: AnswerVerificationTarget,
  questionId: string,
  runtime: AiMigrationRuntime,
  validatePreview?: DynamicPreviewValidator,
  workerIndex = 0,
): Promise<QuestionOutcome> {
  const before = await withGroupedContentV3(root, () => loadContentV2Question(root, target.topicId, target.quizId, questionId))
  if (!isCheckable(before)) return { status: "skipped" }
  const record = questionRecord(before)
  try {
    const [imagePaths, sharedContext] = await withGroupedContentV3(root, async () => {
      const sharedContext = await loadAiSharedContext(contentQuizDirectory(root, target.topicId, target.quizId), before)
      return [await questionImagePaths(root, target, record, sharedContext), sharedContext] as const
    })
    const result = await runtime.service.answerStaticQuestion({
      question: record,
      imagePaths,
      comment: verifyStaticAnswerCommand.name,
      context: {
        ...(sharedContext ? { sharedContext } : {}),
        contestId: target.topicId,
        quizId: target.quizId,
        title: target.title,
        commandInstruction: verifyStaticAnswerCommand.instruction,
        conversationMode: false,
        questionDataOnly: true,
      },
    })
    if (runtime.cancelled) return { status: "cancelled" }
    await handOffRejected(runtime, root, target, questionId, { operation: "answer", instructions: verifyStaticAnswerCommand.name, question: record,
      ...(result.rejected ? { outcome: { rejected: result.rejected } } : {}) })
    const note = result.aiResponse?.replace(/\s+/g, " ").slice(0, 400)
    if (result.verdict === "needs_review") return await withQuizWriteLock(target.topicId, target.quizId, () => withGroupedContentV3(root, async () => {
      const latest = await loadContentV2Question(root, target.topicId, target.quizId, questionId)
      if (!isCheckable(latest)) return { status: "skipped" as const, message: "The question changed while it was being checked." }
      const [topic, quiz] = await Promise.all([loadContentV2Topic(root, target.topicId), loadContentV2Quiz(root, target.topicId, target.quizId)])
      // Content stays as it is; both reviews are reopened so a person goes through the question again.
      await saveContentV2Question(root, topic, quiz, { ...latest, reviewStages: { static: false, dynamic: false } })
      return { status: "needs_review" as const, message: note }
    }))
    const checked = applyAiAnswer(record as ContestQuizQuestionRecord, result)
    const proposed: CompetitionQuestionV2 = {
      ...before,
      answer: checked.answer as CompetitionQuestionV2["answer"],
      explanation: checked.explanation as CompetitionQuestionV2["explanation"],
    }
    if (contentValuesEqual(staticReviewSnapshot(before), staticReviewSnapshot(proposed))) return { status: "verified" }
    const saved = await withQuizWriteLock(target.topicId, target.quizId, () => withGroupedContentV3(root, async () => {
      const latest = await loadContentV2Question(root, target.topicId, target.quizId, questionId)
      if (!isCheckable(latest) || !contentValuesEqual(staticReviewSnapshot(before), staticReviewSnapshot(latest)))
        return { status: "skipped" as const, message: "The question was edited while it was being checked, so the fix was not saved." }
      const [topic, quiz] = await Promise.all([loadContentV2Topic(root, target.topicId), loadContentV2Quiz(root, target.topicId, target.quizId)])
      // Saving records a static review history entry. A changed static question needs both reviews again,
      // because the dynamic version is checked against it.
      await saveContentV2Question(root, topic, quiz, {
        ...latest, answer: proposed.answer, explanation: proposed.explanation,
        reviewStages: { static: false, dynamic: false },
      })
      // A correct answer only gets its explanations rewritten in the house style; report that apart from real fixes.
      return { status: result.verdict === "correct" ? "restyled" as const : "fixed" as const, message: note }
    }))
    if ((saved.status !== "fixed" && saved.status !== "restyled") || runtime.cancelled) return saved
    // A truly dynamic version must follow the fixed static answer and explanation.
    const sync = validatePreview
      ? await syncDynamicWithStatic({ root, topicId: target.topicId, quizId: target.quizId, quizTitle: target.title,
          questionId, service: runtime.service, validatePreview, imagePaths,
          sessionKey: `verify-answers:${target.topicId}/${target.quizId}:${workerIndex}`,
          answerChanged: !contentValuesEqual(before.answer, proposed.answer) })
          .catch(cause => runtime.cancelled ? { status: "not-dynamic" as const } : isAiServiceUnavailableError(cause) ? Promise.reject(cause)
            : { status: "failed" as const, message: cause instanceof Error ? cause.message : String(cause) })
      : { status: "failed" as const, message: "Dynamic preview validation is unavailable." }
    const dynamicNote = sync.status === "updated" ? " Dynamic version updated to match."
      : sync.status === "already-matches" ? " Dynamic version already matches."
      : sync.status === "failed" ? ` Dynamic version not updated (left unreviewed): ${sync.message}` : ""
    return { ...saved, message: `${saved.message ?? ""}${dynamicNote}`.trim(), dynamic: sync.status }
  } catch (cause) {
    if (runtime.cancelled) return { status: "cancelled" }
    if (isAiServiceUnavailableError(cause)) throw cause
    return { status: "failed", message: cause instanceof Error ? cause.message : String(cause) }
  }
}

/** Points every finished quiz task's Open button at the quiz, also for jobs that finished before routes existed. */
export async function refreshAnswerVerificationRoutes(job: AiMigrationJob, root: string) {
  const tasks = storedAiQuestionTasks(job)
  for (const target of storedAnswerVerificationRequest(job).quizzes) {
    const task = tasks.find(item => item.id === answerVerificationTaskId(target))
    if (task && ["completed", "failed"].includes(task.status))
      task.resultRoute = await answerVerificationQuizRoute(root, target).catch(() => task.resultRoute)
  }
}

/** Questions of one quiz checked at the same time. */
const questionConcurrency = 3

function byQuestionNumber(left: string, right: string) {
  return Number(left.match(/^q(\d+)/)?.[1] ?? 0) - Number(right.match(/^q(\d+)/)?.[1] ?? 0)
}

export async function waitWhilePaused(runtime: AiMigrationRuntime) {
  if (!runtime.paused) return
  // Several workers can wait at once, so resuming wakes all of them.
  await new Promise<void>(resolve => {
    const earlier = runtime.resume
    runtime.resume = () => { earlier?.(); resolve() }
  })
  runtime.resume = undefined
}

/** Runs /verify-answer on every selected static question, one quiz task at a time with a few questions in parallel, saving fixes as pending static reviews. */
export async function runAnswerVerification(
  job: AiMigrationJob,
  runtime: AiMigrationRuntime,
  root: string,
  persist: () => Promise<void>,
  validatePreview?: DynamicPreviewValidator,
) {
  const request = storedAnswerVerificationRequest(job)
  const counts = answerVerificationCounts(job)
  const done = new Set(Array.isArray(job.context.verifyDone) ? job.context.verifyDone.map(String) : [])
  const tasks = storedAiQuestionTasks(job)
  // Parallel workers share one job file, so saves go out one after another.
  let persistQueue: Promise<void> = Promise.resolve()
  const persistSerially = () => (persistQueue = persistQueue.catch(() => undefined).then(persist))
  await refreshAnswerVerificationRoutes(job, root)
  // Count every waiting quiz's questions up front, so the job shows checked/total questions for the whole run.
  for (const target of request.quizzes) {
    const task = tasks.find(item => item.id === answerVerificationTaskId(target))
    if (!task || task.status !== "pending" || task.total !== undefined) continue
    const questions = await withGroupedContentV3(root, () => quizQuestions(root, target)).catch(() => undefined)
    if (questions) task.total = questions.filter(question => isCheckable(question)
      && (request.scope === "all" || questionHasImages(questionRecord(question)))).length
  }
  await persistSerially()
  for (const target of request.quizzes) {
    await waitWhilePaused(runtime)
    if (runtime.cancelled) return
    const task = tasks.find(item => item.id === answerVerificationTaskId(target))
    if (!task || task.status !== "pending") continue
    startJobTask(task)
    job.currentQuestion = target.title
    await persist()
    let questions: ContentV2Question[]
    try {
      questions = await withGroupedContentV3(root, () => quizQuestions(root, target))
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      job.errors.push({ questionNo: target.title, message })
      finishJobTask(task, "failed", [message])
      await persist()
      continue
    }
    const selected = questions.filter(question => isCheckable(question)
      && (request.scope === "all" || questionHasImages(questionRecord(question))))
    task.total = selected.length
    task.completed = selected.filter(question => done.has(`${target.topicId}/${target.quizId}/${question.id}`)).length
    const details = task.details.filter(detail => !/^\d+ (?:verified|correct) · \d+ fixed|^\d+ answer fixed · /.test(detail))
    const tally = { verified: 0, fixed: 0, restyled: 0, needsReview: 0, failed: 0 }
    const pending = selected.filter(question => !done.has(`${target.topicId}/${target.quizId}/${question.id}`))
    const active = new Set<string>()
    let next = 0
    let stopped = false
    // Questions are independent, so a few run at once. Each worker keeps its own AI session for dynamic sync.
    const worker = async (workerIndex: number) => {
      while (!stopped && next < pending.length) {
        await waitWhilePaused(runtime)
        if (runtime.cancelled) { stopped = true; return }
        const question = pending[next++]
        const key = `${target.topicId}/${target.quizId}/${question.id}`
        active.add(question.id)
        job.currentQuestion = `${target.title} · ${[...active].join(", ")}`
        await persistSerially()
        const outcome = await verifyQuestion(root, target, question.id, runtime, validatePreview, workerIndex)
        active.delete(question.id)
        if (outcome.status === "cancelled") { stopped = true; return }
        counts.checked += 1
        if (outcome.status === "verified") { counts.verified += 1; tally.verified += 1 }
        if (outcome.dynamic === "updated") counts.dynamicUpdated += 1
        if (outcome.status === "restyled") { counts.restyled += 1; tally.restyled += 1; details.push(`${question.id} explanation restyled${outcome.message ? `: ${outcome.message}` : "."}`) }
        if (outcome.status === "fixed") { counts.fixed += 1; tally.fixed += 1; details.push(`${question.id} fixed${outcome.message ? `: ${outcome.message}` : "."}`) }
        if (outcome.status === "needs_review") { counts.needsReview += 1; tally.needsReview += 1; details.push(`${question.id} needs review${outcome.message ? `: ${outcome.message}` : "."}`) }
        if (outcome.status === "skipped") { counts.skipped += 1; if (outcome.message) details.push(`${question.id} skipped: ${outcome.message}`) }
        if (outcome.status === "failed") {
          counts.failed += 1; tally.failed += 1
          details.push(`${question.id} failed: ${outcome.message ?? "AI check failed."}`)
          job.errors.push({ questionNo: `${target.title} · ${question.id}`, message: outcome.message ?? "AI check failed." })
        }
        details.sort(byQuestionNumber)
        done.add(key)
        job.context.verifyDone = [...done]
        task.completed = (task.completed ?? 0) + 1
        task.details = details
        await persistSerially()
      }
    }
    // A worker that hits an unavailable AI service stops the others from taking new questions; the job then pauses as before.
    const results = await Promise.allSettled(Array.from({ length: Math.min(questionConcurrency, pending.length) },
      (_, index) => worker(index).catch(cause => { stopped = true; throw cause })))
    await persistQueue
    const rejected = results.find((result): result is PromiseRejectedResult => result.status === "rejected")
    if (rejected) throw rejected.reason
    if (stopped || runtime.cancelled) return
    const failed = details.some(detail => / failed: /.test(detail))
    task.resultRoute = await answerVerificationQuizRoute(root, target).catch(() => undefined)
    finishJobTask(task, failed ? "failed" : "completed", [
      selected.length ? `${tally.fixed} answer fixed · ${tally.restyled} restyled · ${tally.verified} unchanged · ${tally.needsReview} need review · ${tally.failed} failed` : "No questions to check.",
      ...details,
    ])
    await persist()
  }
}
