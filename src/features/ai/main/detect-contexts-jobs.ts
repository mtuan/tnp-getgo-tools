import type { AiMigrationJob } from "../../../shared/domain/models.js"
import { isAiCliProviderPreference, type AiCliProviderPreference } from "../../../shared/domain/ai-cli-provider.js"
import type { CompetitionQuestionV2, ContentV2Question } from "../../topics/domain/content-v2.js"
import { contextQuestionKind } from "../../topics/domain/shared-context.js"
import { withGroupedContentV3 } from "../../topics/repository/content-source.js"
import { contentQuizDirectory, loadContentV2Quiz, loadContentV2Topic, saveContentV2Question } from "../../topics/repository/content-v2-repository.js"
import { createJobTask, finishJobTask, startJobTask } from "../../jobs/main/job-task-tracker.js"
import { storedAiQuestionTasks } from "./ai-question-job-report.js"
import type { AiMigrationRuntime } from "./ai-migration-runner.js"
import { answerVerificationQuizRoute, quizQuestions, verifyQuestion, waitWhilePaused } from "./answer-verification-jobs.js"
import type { CliAiProvider } from "./cli-ai-provider.js"
import type { DynamicPreviewValidator } from "./dynamic-preview-validation.js"
import { fixQuizContexts } from "./fix-contexts.js"
import { claimContextId, isCompetitionContext, joinedText } from "./fix-contexts-plan.js"
import { pdfContextsInstruction } from "./pdf-import-contexts.js"
import { showContextsAsPrinted } from "./quiz-context-crops.js"
import { withQuizWriteLock } from "./quiz-write-lock.js"
import { isAiServiceUnavailableError } from "./ai-service-availability.js"

/**
 * "Detect contexts": for quizzes imported before context questions existed, finds the lead-ins several questions
 * share, saves each as a context question linked from those questions (with the repeated lead-in removed from their
 * text), then re-solves every linked question with its context, fixing answers and explanations as pending reviews.
 */
export interface DetectContextsTarget { topicId: string; quizId: string; title: string }
export interface DetectContextsRequest {
  title: string; route: string; provider: AiCliProviderPreference; quizzes: DetectContextsTarget[]
  /** "fix" also corrects the contexts a quiz already has (see fix-contexts.ts); without it such quizzes are skipped. */
  mode?: "fix"
}
export interface DetectContextsCounts { quizzes: number; contexts: number; linked: number; fixed: number; unchanged: number; needsReview: number; failed: number; skipped: number }

const idPattern = /^[a-z][a-z0-9_-]*$/

export function parseDetectContextsRequest(value: unknown): DetectContextsRequest {
  const input = value && typeof value === "object" ? value as Record<string, unknown> : {}
  const quizzes = Array.isArray(input.quizzes) ? input.quizzes : []
  if (typeof input.title !== "string" || !input.title.trim() || typeof input.route !== "string"
    || !isAiCliProviderPreference(input.provider) || !quizzes.length
    || !quizzes.every(quiz => quiz && typeof quiz === "object"
      && idPattern.test(String((quiz as Record<string, unknown>).topicId))
      && idPattern.test(String((quiz as Record<string, unknown>).quizId))
      && typeof (quiz as Record<string, unknown>).title === "string"))
    throw new Error("Choose at least one quiz and a provider to detect context questions.")
  const unique = new Map<string, DetectContextsTarget>()
  for (const quiz of quizzes as DetectContextsTarget[])
    unique.set(`${quiz.topicId}/${quiz.quizId}`, { topicId: quiz.topicId, quizId: quiz.quizId, title: quiz.title.trim() || quiz.quizId })
  return { title: input.title.trim(), route: input.route, provider: input.provider, quizzes: [...unique.values()],
    ...(input.mode === "fix" ? { mode: "fix" as const } : {}) }
}

export const detectContextsTaskId = (target: Pick<DetectContextsTarget, "topicId" | "quizId">) => `contexts-${target.topicId}-${target.quizId}`

const emptyCounts = (): DetectContextsCounts => ({ quizzes: 0, contexts: 0, linked: 0, fixed: 0, unchanged: 0, needsReview: 0, failed: 0, skipped: 0 })

export function detectContextsContext(request: DetectContextsRequest): Record<string, unknown> {
  return {
    detectContexts: { title: request.title, route: request.route, provider: request.provider, ...(request.mode ? { mode: request.mode } : {}) },
    detectTargets: request.quizzes,
    detectCounts: emptyCounts(),
    jobTasks: request.quizzes.map(quiz => createJobTask(detectContextsTaskId(quiz), quiz.title)),
  }
}

export function storedDetectContextsRequest(job: AiMigrationJob): DetectContextsRequest {
  return parseDetectContextsRequest({ ...(job.context.detectContexts as Record<string, unknown> ?? {}), quizzes: job.context.detectTargets })
}

export function detectContextsCounts(job: AiMigrationJob): DetectContextsCounts {
  const stored = (job.context.detectCounts ?? {}) as Partial<DetectContextsCounts>
  const counts = emptyCounts()
  for (const key of Object.keys(counts) as Array<keyof DetectContextsCounts>) counts[key] = Number(stored[key]) || 0
  job.context.detectCounts = counts
  return counts
}

/** What the AI returns for one quiz. */
export interface DetectedContext {
  key: string
  text_en: string
  text_vn: string
  images: string[]
  questions: Array<{ questionId: string; text_en: string; text_vn: string; assets: string[] }>
}

const string = { type: "string" }
const strings = { type: "array", items: string }
const outputSchema = {
  type: "object", additionalProperties: false, required: ["contexts"],
  properties: { contexts: { type: "array", items: {
    type: "object", additionalProperties: false, required: ["key", "text_en", "text_vn", "images", "questions"],
    properties: {
      key: string, text_en: string, text_vn: string, images: strings,
      questions: { type: "array", items: {
        type: "object", additionalProperties: false, required: ["questionId", "text_en", "text_vn", "assets"],
        properties: { questionId: string, text_en: string, text_vn: string, assets: strings },
      } },
    },
  } } },
}

const systemPrompt = "Find the shared lead-ins in this quiz, following the getgo-pdf-quiz-import skill's shared context rules."
  + pdfContextsInstruction
  + " The questions are already transcribed: context.questions lists each with its ID, printed number, English and Vietnamese text and"
  + " image references, and the PDF text it came from when known. For each lead-in, return key, its text in text_en and text_vn"
  + " (copied verbatim from where it appears now, Markdown tables and line breaks kept; text_vn empty if there is no Vietnamese),"
  + " images: the asset references that belong to the lead-in rather than to one question, and questions: every question that uses it"
  + " with its text in text_en and text_vn after removing the lead-in, and assets: that question's remaining image references."
  + " Copy everything else verbatim: never reword, solve, translate or shorten a question beyond removing the lead-in."
  + " A question whose text does not contain the lead-in keeps its text unchanged. Return an empty contexts array when there is none."

type Planned = {
  id: string
  order: number
  context: DetectedContext
  updates: Array<{ question: CompetitionQuestionV2; text_en: string; text_vn: string; assets: string[] }>
}

const isReviewedStatic = (question: CompetitionQuestionV2) => question.reviewStages?.static ?? question.status === "reviewed"
const assetsIn = (question: CompetitionQuestionV2) => new Set([
  ...question.assets,
  ...[joinedText(question.text.en), joinedText(question.text.vi)].flatMap(text => text ? [...text.matchAll(/\((asset:[^\s)]+)\)/g)].map(match => match[1]) : []),
])

/**
 * Checks the AI's answer against the quiz: each question joins at most one context, reviewed questions are left alone,
 * image references must already be in the quiz, and a question's text may only lose the lead-in, never grow.
 */
export function planDetectedContexts(questions: readonly ContentV2Question[], detected: readonly DetectedContext[]) {
  const byId = new Map(questions.filter((question): question is CompetitionQuestionV2 =>
    question.type === "competition-question" && !isCompetitionContext(question)).map(question => [question.id, question]))
  const ordered = [...questions].sort((left, right) => left.order - right.order)
  const ids = new Set(questions.map(question => question.id))
  const claimed = new Set<string>()
  const planned: Planned[] = []
  const notes: string[] = []
  for (const [index, context] of detected.entries()) {
    const label = context.key || `#${index + 1}`
    const users = context.questions.filter(item => byId.has(item.questionId) && !claimed.has(item.questionId))
    if (!context.text_en.trim() || users.length < 2) { notes.push(`Ignored lead-in ${label}: it needs text and at least two questions.`); continue }
    const reviewed = users.filter(item => isReviewedStatic(byId.get(item.questionId)!))
    if (reviewed.length) { notes.push(`Left lead-in ${label} for manual work: ${reviewed.map(item => item.questionId).join(", ")} already reviewed.`); continue }
    const known = new Set(users.flatMap(item => [...assetsIn(byId.get(item.questionId)!)]))
    const images = context.images.filter(reference => known.has(reference))
    const updates = users.map(item => {
      const question = byId.get(item.questionId)!
      const originalEn = joinedText(question.text.en)
      const originalVi = joinedText(question.text.vi)
      // Only a shorter, non-empty text is a removal; anything else keeps the question as it is.
      const trimmed = (next: string, original: string) => next.trim() && next.trim().length < original.trim().length ? next.trim() : original
      const own = assetsIn(question)
      return {
        question,
        text_en: trimmed(item.text_en, originalEn),
        text_vn: originalVi ? trimmed(item.text_vn, originalVi) : "",
        assets: item.assets.filter(reference => question.assets.includes(reference) || (own.has(reference) && !images.includes(reference))),
      }
    })
    users.forEach(item => claimed.add(item.questionId))
    const first = Math.min(...updates.map(update => update.question.order))
    const previous = ordered.filter(question => question.order < first).at(-1)?.order
    const id = claimContextId(context.key, index, ids)
    planned.push({ id, order: ((previous ?? first - 1) + first) / 2,
      context: { ...context, images }, updates: updates.sort((left, right) => left.question.order - right.question.order) })
  }
  return { planned, notes }
}

/** Runs one quiz: detect, save contexts and links, then re-solve the linked questions. */
async function detectQuizContexts(
  job: AiMigrationJob, root: string, target: DetectContextsTarget, runtime: AiMigrationRuntime, codex: CliAiProvider,
  counts: DetectContextsCounts, validatePreview: DynamicPreviewValidator | undefined, details: string[], persist: () => Promise<void>,
) {
  const questions = await withGroupedContentV3(root, () => quizQuestions(root, target))
  if (questions.some(isCompetitionContext)) { counts.skipped += 1; details.push("Skipped: this quiz already has context questions."); return }
  const candidates = questions.filter((question): question is CompetitionQuestionV2 => question.type === "competition-question")
  if (!candidates.some(question => !isReviewedStatic(question))) { counts.skipped += 1; details.push("Skipped: every question is reviewed."); return }
  const response = await codex.generate({
    promptCacheKey: "getgo-detect-contexts",
    systemPrompt,
    payload: {
      task: "detect-shared-contexts", currentDate: new Date().toISOString().slice(0, 10),
      administratorInstructions: "Find lead-ins shared by several questions in this quiz.",
      context: {
        sourceOnly: true, contestId: target.topicId, quizId: target.quizId, title: target.title,
        questions: candidates.map(question => ({
          questionId: question.id, number: Number(question.id.match(/^q(\d+)$/)?.[1] ?? question.order + 1),
          text_en: joinedText(question.text.en), text_vn: joinedText(question.text.vi), assets: question.assets,
          ...(question.sourceContent?.rawText ? { sourceText: question.sourceContent.rawText } : {}),
        })),
      },
    },
    outputSchema,
  })
  if (runtime.cancelled) return
  const detected = Array.isArray((response.output as { contexts?: DetectedContext[] }).contexts)
    ? (response.output as { contexts: DetectedContext[] }).contexts : []
  const { planned, notes } = planDetectedContexts(questions, detected)
  details.push(...notes)
  if (!planned.length) { details.push("No shared lead-ins found."); return }
  // The contexts as printed in the quiz's PDF, when they can be cut out of it.
  const directory = await withGroupedContentV3(root, async () => contentQuizDirectory(root, target.topicId, target.quizId))
  const linkedTo = new Map(planned.flatMap(plan => plan.updates.map(update => [update.question.id, plan] as const)))
  const printed = await showContextsAsPrinted({
    root, directory, generate: codex.generate.bind(codex),
    contexts: planned.map(({ id, context }) => ({ id, assets: context.images,
      text: { en: context.text_en.trim(), ...(context.text_vn.trim() ? { vi: context.text_vn.trim() } : {}) } })),
    questions: candidates.map(question => {
      const plan = linkedTo.get(question.id)
      return plan ? { ...question, contextRef: plan.id, assets: plan.updates.find(update => update.question.id === question.id)!.assets } : question
    }),
  })
  details.push(...printed.notes)
  if (runtime.cancelled) return
  // Saved under the quiz lock, and only when the linked questions are unchanged since they were read.
  const saved = await withQuizWriteLock(target.topicId, target.quizId, () => withGroupedContentV3(root, async () => {
    const [topic, quiz, latest] = await Promise.all([
      loadContentV2Topic(root, target.topicId), loadContentV2Quiz(root, target.topicId, target.quizId), quizQuestions(root, target),
    ])
    const current = new Map(latest.map(question => [question.id, question]))
    const written: Planned[] = []
    for (const plan of planned) {
      if (plan.updates.some(update => JSON.stringify(current.get(update.question.id)) !== JSON.stringify(update.question))) {
        details.push(`Left ${plan.id} out: its questions were edited while the job ran.`)
        continue
      }
      await saveContentV2Question(root, topic, quiz, {
        schemaVersion: 2, id: plan.id, order: plan.order, type: "competition-question", kind: contextQuestionKind,
        status: "pending", text: { en: plan.context.text_en.trim(), ...(plan.context.text_vn.trim() ? { vi: plan.context.text_vn.trim() } : {}) },
        assets: plan.context.images, answer: {}, ...printed.contexts.get(plan.id),
      })
      for (const update of plan.updates)
        await saveContentV2Question(root, topic, quiz, {
          ...update.question, contextRef: plan.id, assets: printed.questions.get(update.question.id)?.assets ?? update.assets,
          text: { ...update.question.text, en: update.text_en, ...(update.text_vn ? { vi: update.text_vn } : {}) },
          reviewStages: { static: false, dynamic: false },
        })
      written.push(plan)
    }
    return written
  }))
  for (const plan of saved) {
    counts.contexts += 1
    counts.linked += plan.updates.length
    details.push(`Created ${plan.id} for ${plan.updates.map(update => update.question.id).join(", ")}.`)
  }
  await resolveLinkedQuestions(job, root, target, saved.flatMap(plan => plan.updates.map(update => update.question.id)),
    runtime, counts, validatePreview, details, persist)
}

/** Linked questions of one quiz re-solved at the same time. */
const questionConcurrency = 4

/** Runs `solve` on every item, a few at a time. The first error stops new items, waits for the running ones, then throws. */
export async function forEachConcurrently<T>(items: readonly T[], limit: number, solve: (item: T) => Promise<void>, stopped: () => boolean) {
  let next = 0
  let failed = false
  const worker = async () => {
    while (!failed && !stopped() && next < items.length)
      await solve(items[next++]).catch(cause => { failed = true; throw cause })
  }
  const results = await Promise.allSettled(Array.from({ length: Math.min(limit, items.length) }, worker))
  const rejected = results.find((result): result is PromiseRejectedResult => result.status === "rejected")
  if (rejected) throw rejected.reason
}

/** Re-solves linked questions with their context; fixes are saved as pending reviews. */
async function resolveLinkedQuestions(
  job: AiMigrationJob, root: string, target: DetectContextsTarget, questionIds: readonly string[], runtime: AiMigrationRuntime,
  counts: DetectContextsCounts, validatePreview: DynamicPreviewValidator | undefined, details: string[],
  persist: () => Promise<void>, solved?: (questionId: string) => void,
) {
  const task = storedAiQuestionTasks(job).find(item => item.id === detectContextsTaskId(target))
  if (task) { task.total = questionIds.length; task.completed = 0 }
  const active = new Set<string>()
  await forEachConcurrently(questionIds, questionConcurrency, async questionId => {
    await waitWhilePaused(runtime)
    if (runtime.cancelled) return
    active.add(questionId)
    job.currentQuestion = `${target.title} · ${[...active].join(", ")}`
    await persist()
    const outcome = await verifyQuestion(root, target, questionId, runtime, validatePreview)
    if (outcome.status === "cancelled") return
    if (outcome.status === "fixed" || outcome.status === "restyled") { counts.fixed += 1; details.push(`${questionId} re-solved and ${outcome.status === "fixed" ? "answer fixed" : "explanation rewritten"}${outcome.message ? `: ${outcome.message}` : "."}`) }
    else if (outcome.status === "verified") counts.unchanged += 1
    else if (outcome.status === "needs_review") { counts.needsReview += 1; details.push(`${questionId} needs review${outcome.message ? `: ${outcome.message}` : "."}`) }
    else if (outcome.status === "failed") { counts.failed += 1; details.push(`${questionId} re-solve failed: ${outcome.message ?? "AI check failed."}`) }
    active.delete(questionId)
    solved?.(questionId)
    if (task) task.completed = (task.completed ?? 0) + 1
    await persist()
  }, () => runtime.cancelled)
}

/** Runs one quiz of a "fix" job: corrects its contexts, then re-solves the questions that gained text or pictures. */
async function fixContexts(
  job: AiMigrationJob, root: string, target: DetectContextsTarget, runtime: AiMigrationRuntime, codex: CliAiProvider,
  counts: DetectContextsCounts, validatePreview: DynamicPreviewValidator | undefined, details: string[], persist: () => Promise<void>,
) {
  // A run paused by a usage limit continues with the questions it had left, since the contexts are already saved.
  const pending = (job.context.contextRechecks ?? {}) as Record<string, string[]>
  const key = detectContextsTaskId(target)
  if (!pending[key]) {
    const plan = await fixQuizContexts(root, target, runtime, codex)
    if (!plan) return
    counts.contexts += plan.contexts.length
    counts.linked += plan.updates.length
    if (!plan.contexts.length && !plan.updates.length && !plan.removed.length) details.push("The contexts already match the source.")
    details.push(...plan.groups, ...plan.removed.map(context => `Removed ${context.id}: ${joinedText(context.text.en)}`), ...plan.notes)
    pending[key] = plan.recheck
    job.context.contextRechecks = pending
    await persist()
  }
  await resolveLinkedQuestions(job, root, target, pending[key], runtime, counts, validatePreview, details, persist,
    questionId => { pending[key] = pending[key].filter(id => id !== questionId) })
}

export async function runDetectContexts(
  job: AiMigrationJob, runtime: AiMigrationRuntime, root: string, codex: CliAiProvider,
  persist: () => Promise<void>, validatePreview?: DynamicPreviewValidator,
) {
  const request = storedDetectContextsRequest(job)
  const counts = detectContextsCounts(job)
  const tasks = storedAiQuestionTasks(job)
  for (const target of request.quizzes) {
    await waitWhilePaused(runtime)
    if (runtime.cancelled) return
    const task = tasks.find(item => item.id === detectContextsTaskId(target))
    if (!task || task.status !== "pending") continue
    startJobTask(task)
    job.currentQuestion = target.title
    await persist()
    const details: string[] = []
    try {
      if (request.mode === "fix") await fixContexts(job, root, target, runtime, codex, counts, validatePreview, details, persist)
      else await detectQuizContexts(job, root, target, runtime, codex, counts, validatePreview, details, persist)
      if (runtime.cancelled) return
      counts.quizzes += 1
      job.processed += 1
      job.succeeded += 1
      task.resultRoute = await answerVerificationQuizRoute(root, target).catch(() => undefined)
      finishJobTask(task, details.some(detail => / failed: /.test(detail)) ? "failed" : "completed", details)
    } catch (cause) {
      if (runtime.cancelled) return
      if (isAiServiceUnavailableError(cause)) throw cause
      const message = cause instanceof Error ? cause.message : String(cause)
      counts.failed += 1
      job.processed += 1
      job.failed += 1
      job.errors.push({ questionNo: target.title, message })
      finishJobTask(task, "failed", [...details, message])
    }
    await persist()
  }
}
