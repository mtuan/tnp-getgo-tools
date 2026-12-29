import { promises as fs } from "node:fs"
import os from "node:os"
import path from "node:path"
import type { AiMigrationJob, ContestQuizQuestionRecord } from "../../../shared/domain/models.js"
import { isAiCliProviderPreference, type AiCliProviderPreference } from "../../../shared/domain/ai-cli-provider.js"
import type { CompetitionQuestionV2, ContentV2Question } from "../../topics/domain/content-v2.js"
import { isContextQuestion } from "../../topics/domain/shared-context.js"
import { withGroupedContentV3 } from "../../topics/repository/content-source.js"
import { contentQuizManifestPath, loadContentV2Question, loadContentV2Quiz, loadContentV2Topic, saveContentV2Question } from "../../topics/repository/content-v2-repository.js"
import { applyAiAnswer } from "../../quiz-editor/domain/apply-ai-answer.js"
import { contentValuesEqual } from "../../quiz-editor/domain/question-comparison.js"
import { applyStaticLatexEdits, staticLatexFields } from "../../quiz-editor/domain/static-latex-fields.js"
import { createJobTask, finishJobTask, startJobTask } from "../../jobs/main/job-task-tracker.js"
import { changedSymbolEdits, symbolFixProblems, type SymbolEdit } from "../domain/symbol-fixes.js"
import { storedAiQuestionTasks } from "./ai-question-job-report.js"
import type { AiMigrationRuntime } from "./ai-migration-runner.js"
import { isAiServiceUnavailableError } from "./ai-service-availability.js"
import { answerVerificationQuizRoute, questionImagePaths, questionRecord, quizQuestions, waitWhilePaused } from "./answer-verification-jobs.js"
import type { DynamicPreviewValidator } from "./dynamic-preview-validation.js"
import { syncDynamicWithStatic } from "./dynamic-static-sync.js"
import type { SymbolCheckResult } from "./fix-symbols-request.js"
import { withJobPanelNote } from "./question-panel-note.js"
import { handOffRejected } from "./rejected-hand-off.js"
import { withQuizWriteLock } from "./quiz-write-lock.js"

/**
 * "Fix wrong symbols": compares every question that is not reviewed with pictures of its PDF pages and corrects letters,
 * signs and formulas that the PDF's hidden text got wrong. A question whose meaning changed is solved again, a dynamic
 * version follows, and every changed question stays or becomes unreviewed. Reviewed questions are never changed.
 */
export interface FixSymbolsTarget { topicId: string; quizId: string; title: string }
export interface FixSymbolsRequest { title: string; route: string; provider: AiCliProviderPreference; quizzes: FixSymbolsTarget[] }
export interface FixSymbolsCounts { quizzes: number; checked: number; corrected: number; answersChanged: number; unchanged: number; reviewed: number; dynamicUpdated: number; dynamicFailed: number; failed: number }

const idPattern = /^[a-z][a-z0-9_-]*$/

export function parseFixSymbolsRequest(value: unknown): FixSymbolsRequest {
  const input = value && typeof value === "object" ? value as Record<string, unknown> : {}
  const quizzes = (Array.isArray(input.quizzes) ? input.quizzes : []) as Array<Record<string, unknown> | null>
  if (typeof input.title !== "string" || !input.title.trim() || typeof input.route !== "string"
    || !isAiCliProviderPreference(input.provider) || !quizzes.length
    || !quizzes.every(quiz => quiz && typeof quiz === "object" && idPattern.test(String(quiz.topicId))
      && idPattern.test(String(quiz.quizId)) && typeof quiz.title === "string"))
    throw new Error("Choose at least one quiz and a provider to fix wrong symbols.")
  const unique = new Map((quizzes as unknown as FixSymbolsTarget[]).map(({ topicId, quizId, title }) =>
    [`${topicId}/${quizId}`, { topicId, quizId, title: title.trim() || quizId }]))
  return { title: input.title.trim(), route: input.route, provider: input.provider, quizzes: [...unique.values()] }
}

const taskId = (target: Pick<FixSymbolsTarget, "topicId" | "quizId">) => `symbols-${target.topicId}-${target.quizId}`

const emptyCounts = (): FixSymbolsCounts => ({ quizzes: 0, checked: 0, corrected: 0, answersChanged: 0, unchanged: 0, reviewed: 0, dynamicUpdated: 0, dynamicFailed: 0, failed: 0 })

export function fixSymbolsContext(request: FixSymbolsRequest): Record<string, unknown> {
  return {
    fixSymbols: { title: request.title, route: request.route, provider: request.provider },
    symbolTargets: request.quizzes,
    symbolCounts: emptyCounts(),
    jobTasks: request.quizzes.map(quiz => createJobTask(taskId(quiz), quiz.title)),
  }
}

export function storedFixSymbolsRequest(job: AiMigrationJob): FixSymbolsRequest {
  return parseFixSymbolsRequest({ ...(job.context.fixSymbols as Record<string, unknown> ?? {}), quizzes: job.context.symbolTargets })
}

export function fixSymbolsCounts(job: AiMigrationJob): FixSymbolsCounts {
  const stored = (job.context.symbolCounts ?? {}) as Partial<FixSymbolsCounts>
  const counts = emptyCounts()
  for (const key of Object.keys(counts) as Array<keyof FixSymbolsCounts>) counts[key] = Number(stored[key]) || 0
  job.context.symbolCounts = counts
  return counts
}

/** Static questions and context passages; linked source questions (`src`) are edited where they live. */
const isFixable = (question: ContentV2Question): question is CompetitionQuestionV2 =>
  question.type === "competition-question" && !question.src

const isReviewed = (question: ContentV2Question) => Boolean((question as { reviewStages?: { static?: boolean } }).reviewStages?.static)

const pagesOf = (question: ContentV2Question) => question.sourceContent?.pages ?? []

/** Questions compared in one request: few enough for a careful look at each, enough to share the page pictures. */
const questionsPerRequest = 6
const requestConcurrency = 3

/** Neighbouring questions with the pages they are printed on. A question without a known page gets every known page of the quiz. */
export function symbolCheckGroups(questions: CompetitionQuestionV2[]): Array<{ questions: CompetitionQuestionV2[]; pages: number[] }> {
  const sorted = (pages: number[]) => [...new Set(pages)].sort((left, right) => left - right)
  const known = sorted(questions.flatMap(pagesOf))
  const groups: Array<{ questions: CompetitionQuestionV2[]; pages: number[] }> = []
  for (let start = 0; start < questions.length; start += questionsPerRequest) {
    const group = questions.slice(start, start + questionsPerRequest)
    groups.push({ questions: group, pages: sorted(group.flatMap(question => pagesOf(question).length ? pagesOf(question) : known)) })
  }
  return groups
}

const recordOf = (question: CompetitionQuestionV2) => {
  const record = questionRecord(question) as ContestQuizQuestionRecord
  if (isContextQuestion(question as { kind?: unknown })) (record as Record<string, unknown>).kind = (question as { kind?: unknown }).kind
  return record
}

const answerPrefix = "Fix symbols:"
const answerOf = (record: ContestQuizQuestionRecord) => {
  const correct = (record.answer as { correct?: unknown } | undefined)?.correct
  return Array.isArray(correct) ? correct.join(", ") : String(correct ?? "")
}

type Outcome = { status: "corrected" | "skipped" | "cancelled"; answerChanged?: string; answerFailed?: string; dynamic?: "updated" | "failed"; message?: string }

async function saveCorrection(
  root: string, target: FixSymbolsTarget, before: CompetitionQuestionV2, edits: SymbolEdit[], answerAffected: boolean,
  runtime: AiMigrationRuntime, validatePreview: DynamicPreviewValidator | undefined, sessionKey: string,
): Promise<Outcome> {
  const context = isContextQuestion(before as { kind?: unknown })
  const corrected = applyStaticLatexEdits(recordOf(before), edits)
  let final = corrected
  let answerFailed: string | undefined
  if (answerAffected && !context) {
    try {
      const imagePaths = await withGroupedContentV3(root, () => questionImagePaths(root, target, corrected))
      const result = await runtime.service.answerStaticQuestion({ question: corrected, imagePaths, context: { sourceOnly: true, title: target.title } })
      final = applyAiAnswer(corrected, result)
    } catch (cause) {
      if (!runtime.cancelled && isAiServiceUnavailableError(cause)) throw cause
      answerFailed = cause instanceof Error ? cause.message : String(cause)
    }
    if (runtime.cancelled) return { status: "cancelled" }
  }
  const [oldAnswer, newAnswer] = [answerOf(corrected), answerOf(final)]
  const answerChanged = oldAnswer === newAnswer ? undefined : `${oldAnswer || "no answer"} → ${newAnswer}`
  const note = answerFailed ? "The question was corrected, but it could not be solved again. Check the answer and explanation."
    : answerChanged ? `The answer changed with the correction: ${answerChanged}.` : undefined
  const proposed: CompetitionQuestionV2 = {
    ...before,
    text: { ...before.text, en: final.text_en as CompetitionQuestionV2["text"]["en"], ...(final.text_vn === undefined ? {} : { vi: final.text_vn as CompetitionQuestionV2["text"]["en"] }) },
    answer: final.answer as CompetitionQuestionV2["answer"],
    explanation: final.explanation as CompetitionQuestionV2["explanation"],
  }
  // A question solved again no longer needs an earlier answer check's note about the wrong symbol.
  const checked = answerAffected && !answerFailed ? { ...proposed, ...withJobPanelNote(proposed, "static", "Check answers:", undefined) } : proposed
  const { aiInstruction } = withJobPanelNote(checked, "static", answerPrefix, note)
  const saved = await withQuizWriteLock(target.topicId, target.quizId, () => withGroupedContentV3(root, async () => {
    const latest = await loadContentV2Question(root, target.topicId, target.quizId, before.id)
    if (!contentValuesEqual(before, latest)) return false
    const [topic, quiz] = await Promise.all([loadContentV2Topic(root, target.topicId), loadContentV2Quiz(root, target.topicId, target.quizId)])
    await saveContentV2Question(root, topic, quiz, {
      ...latest, text: proposed.text, answer: proposed.answer, explanation: proposed.explanation, aiInstruction,
      status: latest.status === "reviewed" ? "pending" : latest.status, reviewStages: { static: false, dynamic: false },
    } as CompetitionQuestionV2)
    return true
  }))
  if (!saved) return { status: "skipped", message: "The question was edited while it was being checked, so nothing was saved." }
  const outcome: Outcome = { status: "corrected", answerChanged, answerFailed }
  if (runtime.cancelled || !before.dynamic || context) return outcome
  if (!validatePreview) return { ...outcome, dynamic: "failed", message: "Dynamic preview validation is unavailable." }
  try {
    const imagePaths = await withGroupedContentV3(root, () => questionImagePaths(root, target, questionRecord(proposed)))
    const sync = await syncDynamicWithStatic({ root, topicId: target.topicId, quizId: target.quizId, quizTitle: target.title,
      questionId: before.id, service: runtime.service, validatePreview, imagePaths, sessionKey, answerChanged: true })
    if (sync.status === "failed") return { ...outcome, dynamic: "failed", message: sync.message }
    return { ...outcome, ...(sync.status === "updated" ? { dynamic: "updated" as const } : {}) }
  } catch (cause) {
    if (runtime.cancelled) return outcome
    if (isAiServiceUnavailableError(cause)) throw cause
    return { ...outcome, dynamic: "failed", message: cause instanceof Error ? cause.message : String(cause) }
  }
}

const byQuestionNumber = (left: string, right: string) =>
  Number(left.match(/^q(\d+)/)?.[1] ?? 0) - Number(right.match(/^q(\d+)/)?.[1] ?? 0)
const short = (text: string) => text.replace(/\s+/g, " ").trim().replace(/[.\s]+$/, "").slice(0, 300)

async function fixQuiz(
  job: AiMigrationJob, target: FixSymbolsTarget, runtime: AiMigrationRuntime, root: string, directory: string,
  details: string[], persist: () => Promise<void>, validatePreview?: DynamicPreviewValidator,
) {
  const counts = fixSymbolsCounts(job)
  const task = storedAiQuestionTasks(job).find(item => item.id === taskId(target))!
  counts.quizzes += 1
  const tally = { corrected: 0, unchanged: 0, failed: 0 }
  const all = (await withGroupedContentV3(root, () => quizQuestions(root, target))).filter(isFixable)
  const questions = all.filter(question => !isReviewed(question))
  const reviewed = all.length - questions.length
  counts.reviewed += reviewed
  const groups = symbolCheckGroups(questions)
  if (groups.some(group => !group.pages.length)) throw new Error("The PDF pages of these questions are not known. Re-import the source instead.")
  // Loaded here because it needs Electron, which the job's other parts do not.
  const { renderPdfPages, resolveQuizSourcePdfPath } = await import("../../topics/main/pdf-source-extraction.js")
  const pdf = questions.length ? await resolveQuizSourcePdfPath(root, await withGroupedContentV3(root, async () => contentQuizManifestPath(root, target.topicId, target.quizId))) : ""
  const pictures = questions.length ? await renderPdfPages(pdf, [...new Set(groups.flatMap(group => group.pages))], directory, 150) : new Map<number, string>()
  task.total = questions.length
  task.completed = 0
  await persist()

  const checkGroup = async ({ questions: group, pages }: (typeof groups)[number], workerIndex: number) => {
    const records = new Map(group.map(question => [question.id, recordOf(question)]))
    const ask = (items: CompetitionQuestionV2[], problems = new Map<string, string[]>()) => runtime.service.checkQuestionSymbols({
      pages, imagePaths: pages.map(page => pictures.get(page)!),
      questions: items.map(question => ({ id: question.id, storedText: question.sourceContent?.rawText ?? "",
        fields: Object.fromEntries([...staticLatexFields(structuredClone(records.get(question.id)!))].map(([id, field]) => [id, field.text])),
        ...(problems.has(question.id) ? { problems: problems.get(question.id) } : {}) })),
    })
    const review = (question: CompetitionQuestionV2, result: SymbolCheckResult) => {
      const edits = changedSymbolEdits(records.get(question.id)!, result.edits)
      return { question, result, edits, problems: symbolFixProblems(records.get(question.id)!, question.sourceContent?.rawText ?? "", edits) }
    }
    const first = await ask(group)
    if (runtime.cancelled) return
    let checks = group.map(question => review(question, first.find(result => result.id === question.id)!))
    const refused = checks.filter(check => check.problems.length)
    if (refused.length) {
      const second = await ask(refused.map(check => check.question), new Map(refused.map(check => [check.question.id, check.problems])))
      if (runtime.cancelled) return
      checks = checks.map(check => check.problems.length ? review(check.question, second.find(result => result.id === check.question.id)!) : check)
    }
    for (const { question, result, edits, problems } of checks) {
      await waitWhilePaused(runtime)
      if (runtime.cancelled) return
      const mismatch = short(result.mismatch)
      try {
        if (problems.length) {
          counts.failed += 1; tally.failed += 1
          const record = records.get(question.id)!
          await handOffRejected(runtime, root, target, question.id, { operation: "answer", instructions: "Fix wrong symbols from the PDF page.", question: record,
            outcome: { rejected: { reasons: problems, result: { latexRevision: edits, correctChoice: "", correctValue: "", explanation: { en: "", vi: "" }, model: "" } } } })
          details.push(`${question.id} not corrected (${mismatch}): ${problems.join(" ")} Compare and apply the refused result in the question's AI conversation.`)
        } else if (!edits.length) {
          counts.unchanged += 1; tally.unchanged += 1
          if (mismatch) details.push(`${question.id} unchanged, please look at it: ${mismatch}.`)
        } else {
          const outcome = await saveCorrection(root, target, question, edits, result.answerAffected, runtime, validatePreview, `fix-symbols:${target.topicId}/${target.quizId}:${workerIndex}`)
          if (outcome.status === "cancelled") return
          if (outcome.status === "skipped") details.push(`${question.id} skipped: ${outcome.message}`)
          else {
            counts.corrected += 1; tally.corrected += 1
            details.push(`${question.id} corrected: ${mismatch || edits.map(edit => edit.id).join(", ")}.${outcome.answerChanged ? ` Answer changed: ${outcome.answerChanged}.` : ""}${outcome.answerFailed ? ` It could not be solved again, so check its answer: ${short(outcome.answerFailed)}.` : ""}`)
            if (outcome.answerChanged) counts.answersChanged += 1
            if (outcome.dynamic === "updated") counts.dynamicUpdated += 1
            if (outcome.dynamic === "failed") { counts.dynamicFailed += 1; details.push(`${question.id} dynamic version not updated (left unreviewed): ${outcome.message ?? "Validation failed."}`) }
          }
        }
      } catch (cause) {
        if (runtime.cancelled) return
        if (isAiServiceUnavailableError(cause)) throw cause
        counts.failed += 1; tally.failed += 1
        details.push(`${question.id} failed: ${cause instanceof Error ? cause.message : String(cause)}`)
      }
      counts.checked += 1
      task.completed = (task.completed ?? 0) + 1
      await persist()
    }
  }

  let next = 0
  let stopped = false
  const worker = async (workerIndex: number) => {
    while (!stopped && next < groups.length) {
      const group = groups[next++]
      await waitWhilePaused(runtime)
      if (runtime.cancelled) return
      job.currentQuestion = `${target.title} · ${group.questions[0].id}–${group.questions.at(-1)!.id}`
      try { await checkGroup(group, workerIndex) }
      catch (cause) {
        if (runtime.cancelled) return
        // An unavailable AI service stops the whole job; the other workers finish their current questions first.
        if (isAiServiceUnavailableError(cause)) { stopped = true; throw cause }
        counts.failed += group.questions.length; tally.failed += group.questions.length
        task.completed = (task.completed ?? 0) + group.questions.length
        details.push(`${group.questions[0].id} to ${group.questions.at(-1)!.id} could not be checked: ${cause instanceof Error ? cause.message : String(cause)}`)
        await persist()
      }
    }
  }
  const results = await Promise.allSettled(Array.from({ length: Math.min(requestConcurrency, groups.length) }, (_, index) => worker(index)))
  const failure = results.find((result): result is PromiseRejectedResult => result.status === "rejected")
  if (failure && !runtime.cancelled) throw failure.reason
  return { ...tally, reviewed }
}

export async function runFixSymbols(
  job: AiMigrationJob, runtime: AiMigrationRuntime, root: string,
  persist: () => Promise<void>, validatePreview?: DynamicPreviewValidator,
) {
  const request = storedFixSymbolsRequest(job)
  for (const target of request.quizzes) {
    await waitWhilePaused(runtime)
    if (runtime.cancelled) return
    const task = storedAiQuestionTasks(job).find(item => item.id === taskId(target))
    if (!task || task.status !== "pending") continue
    startJobTask(task)
    job.currentQuestion = target.title
    await persist()
    const details: string[] = []
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-fix-symbols-"))
    try {
      const tally = await fixQuiz(job, target, runtime, root, directory, details, persist, validatePreview)
      if (runtime.cancelled) return
      job.processed += 1
      job.succeeded += 1
      task.resultRoute = await answerVerificationQuizRoute(root, target).catch(() => undefined)
      finishJobTask(task, tally.failed ? "failed" : "completed",
        [`${tally.corrected} corrected · ${tally.unchanged} match the page · ${tally.reviewed} already reviewed, not changed · ${tally.failed} failed`, ...details.sort(byQuestionNumber)])
    } catch (cause) {
      if (runtime.cancelled) return
      if (isAiServiceUnavailableError(cause)) throw cause
      const message = cause instanceof Error ? cause.message : String(cause)
      job.processed += 1
      job.failed += 1
      job.errors.push({ questionNo: target.title, message })
      finishJobTask(task, "failed", [...details.sort(byQuestionNumber), message])
    } finally {
      await fs.rm(directory, { recursive: true, force: true })
    }
    await persist()
  }
}
