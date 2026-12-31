import type { AiMigrationJob, ContestQuizQuestionRecord, DeploymentJobReportStep, QuizQuestionRecord, RejectedAiProposal } from "../../../shared/domain/models.js"
import { isAiCliProviderPreference, type AiCliProviderPreference } from "../../../shared/domain/ai-cli-provider.js"
import type { CompetitionQuestionV2, ContentV2Question } from "../../topics/domain/content-v2.js"
import { isContextQuestion } from "../../topics/domain/shared-context.js"
import { withGroupedContentV3 } from "../../topics/repository/content-source.js"
import { loadContentV2Question, loadContentV2Quiz, loadContentV2Topic, saveContentV2Question } from "../../topics/repository/content-v2-repository.js"
import { contentValuesEqual } from "../../quiz-editor/domain/question-comparison.js"
import {
  choicesOf, keepsEnglishChoices, planVietnameseChoices, vietnameseChoiceProblems, vietnameseChoicesOf, withPlannedChoices, type VietnameseChoicesPlan,
} from "../../quiz-editor/domain/vietnamese-choices.js"
import { dynamicWithVietnameseChoices } from "../../quiz-editor/domain/vietnamese-choices-dynamic.js"
import { createJobTask, finishJobTask, startJobTask } from "../../jobs/main/job-task-tracker.js"
import { storedAiQuestionTasks } from "./ai-question-job-report.js"
import type { AiMigrationRuntime } from "./ai-migration-runner.js"
import { answerVerificationQuizRoute, questionImagePaths, questionRecord, quizQuestions, waitWhilePaused } from "./answer-verification-jobs.js"
import type { DynamicPreviewValidator } from "./dynamic-preview-validation.js"
import { syncDynamicWithStatic } from "./dynamic-static-sync.js"
import { handOffRejected } from "./rejected-hand-off.js"
import { withQuizWriteLock } from "./quiz-write-lock.js"
import { isAiServiceUnavailableError } from "./ai-service-availability.js"

/**
 * "Translate answer options": a script finds the questions whose options miss Vietnamese or English text or hold both in one
 * (`planVietnameseChoices`), the AI works on only those, and a dynamic version gets the same text. Only translations are added: the review status of a question stays as it was.
 */
export interface TranslateChoicesTarget { topicId: string; quizId: string; title: string }
export interface TranslateChoicesRequest { title: string; route: string; provider: AiCliProviderPreference; quizzes: TranslateChoicesTarget[] }
export interface TranslateChoicesCounts { quizzes: number; checked: number; translated: number; unchanged: number; vietnameseOnly: number; dynamicUpdated: number; dynamicFailed: number; failed: number }

const idPattern = /^[a-z][a-z0-9_-]*$/

export function parseTranslateChoicesRequest(value: unknown): TranslateChoicesRequest {
  const input = value && typeof value === "object" ? value as Record<string, unknown> : {}
  const quizzes = Array.isArray(input.quizzes) ? input.quizzes : []
  if (typeof input.title !== "string" || !input.title.trim() || typeof input.route !== "string"
    || !isAiCliProviderPreference(input.provider) || !quizzes.length
    || !quizzes.every(quiz => quiz && typeof quiz === "object"
      && idPattern.test(String((quiz as Record<string, unknown>).topicId))
      && idPattern.test(String((quiz as Record<string, unknown>).quizId))
      && typeof (quiz as Record<string, unknown>).title === "string"))
    throw new Error("Choose at least one quiz and a provider to translate answer options.")
  const unique = new Map<string, TranslateChoicesTarget>()
  for (const quiz of quizzes as TranslateChoicesTarget[])
    unique.set(`${quiz.topicId}/${quiz.quizId}`, { topicId: quiz.topicId, quizId: quiz.quizId, title: quiz.title.trim() || quiz.quizId })
  return { title: input.title.trim(), route: input.route, provider: input.provider, quizzes: [...unique.values()] }
}

const taskId = (target: Pick<TranslateChoicesTarget, "topicId" | "quizId">) => `choices-${target.topicId}-${target.quizId}`

const emptyCounts = (): TranslateChoicesCounts => ({ quizzes: 0, checked: 0, translated: 0, unchanged: 0, vietnameseOnly: 0, dynamicUpdated: 0, dynamicFailed: 0, failed: 0 })

export function translateChoicesContext(request: TranslateChoicesRequest): Record<string, unknown> {
  return {
    translateChoices: { title: request.title, route: request.route, provider: request.provider },
    choicesTargets: request.quizzes,
    choicesCounts: emptyCounts(),
    jobTasks: request.quizzes.map(quiz => createJobTask(taskId(quiz), quiz.title)),
  }
}

export function storedTranslateChoicesRequest(job: AiMigrationJob): TranslateChoicesRequest {
  return parseTranslateChoicesRequest({ ...(job.context.translateChoices as Record<string, unknown> ?? {}), quizzes: job.context.choicesTargets })
}

export function translateChoicesCounts(job: AiMigrationJob): TranslateChoicesCounts {
  const stored = (job.context.choicesCounts ?? {}) as Partial<TranslateChoicesCounts>
  const counts = emptyCounts()
  for (const key of Object.keys(counts) as Array<keyof TranslateChoicesCounts>) counts[key] = Number(stored[key]) || 0
  job.context.choicesCounts = counts
  return counts
}

/** Static questions with options; a linked source question (`src`) is translated where it lives. */
export function choicesPlanOf(question: ContentV2Question): VietnameseChoicesPlan {
  if (question.type !== "competition-question" || (question as { src?: unknown }).src || isContextQuestion(question as { kind?: unknown })) return { kind: "done" }
  return planVietnameseChoices(question.answer, question.text.vi, question.text.en)
}

/**
 * A finished question whose dynamic version may still miss the Vietnamese options, because its job was interrupted or could not add
 * them. The check itself runs without AI.
 */
export function mayMissDynamicOptions(question: ContentV2Question): question is CompetitionQuestionV2 {
  return question.type === "competition-question" && !(question as { src?: unknown }).src && !isContextQuestion(question as { kind?: unknown })
    && Boolean(question.dynamic) && Object.keys(vietnameseChoicesOf(question.answer)).length > 0
}

/** Written by jobs from before 2026-12-31, which could not add English text. */
const vietnameseOnlyNote = "has options in Vietnamese only. Add their English text by hand."

/** The quizzes the job page lists: one without questions to translate is left out, unless it failed or needs English text by hand. */
export function listedTranslateChoicesTasks<T extends Pick<DeploymentJobReportStep, "status" | "total" | "details">>(tasks: T[]): T[] {
  return tasks.filter(task => task.total !== 0 || task.status === "failed" || task.details.some(detail => detail.endsWith(vietnameseOnlyNote)))
}

/** A quiz's questions with their plans, the ones to work on, and why the whole quiz is left alone, if it is. */
async function quizChoicesPlan(root: string, target: TranslateChoicesTarget) {
  const { questions, supported } = await withGroupedContentV3(root, async () => {
    const [quiz, questions] = await Promise.all([loadContentV2Quiz(root, target.topicId, target.quizId), quizQuestions(root, target)])
    const languages = (quiz as { supportedLanguages?: string[] }).supportedLanguages
    return { questions, supported: !languages || (languages.includes("en") && languages.includes("vi")) }
  })
  const skipReason = keepsEnglishChoices(target.topicId) ? "This contest is in English, so its options stay in English."
    : supported ? undefined : "This quiz is in one language only."
  const plans = skipReason ? [] : questions.map(question => ({ question, plan: choicesPlanOf(question) }))
  const pending = plans.filter(item => item.plan.kind !== "done" || mayMissDynamicOptions(item.question)).map(item => item.question)
  return { questions, pending, skipReason }
}

/** Questions translated at the same time within one quiz. */
const questionConcurrency = 3

type Outcome = { status: "translated" | "unchanged" | "skipped" | "refused" | "cancelled"; usedAi?: boolean; dynamic?: "updated" | "failed"; message?: string }
type AiPlan = Extract<VietnameseChoicesPlan, { kind: "ai" }>
type AiChoices = Awaited<ReturnType<AiMigrationRuntime["service"]["translateChoices"]>>

/** The refused translation as a normal AI result, so a person can compare and apply it on the question's page. */
function refusedResult(question: CompetitionQuestionV2, plan: AiPlan, output: AiChoices, reasons: string[]): RejectedAiProposal {
  const text = (value: unknown) => Array.isArray(value) ? value.join("\n") : String(value ?? "")
  const answer = question.answer as { correct?: unknown; unit?: unknown }
  const known = new Set(Object.keys(choicesOf(answer)))
  const english = { ...plan.choices, ...Object.fromEntries(output.splits.map(item => [item.key, item.en])) }
  const vietnamese = { ...plan.choices_vn, ...Object.fromEntries([...output.splits, ...output.translations].map(item => [item.key, item.vi])) }
  const list = (values: Record<string, string>) => Object.entries(values).filter(([key, value]) => known.has(key) && value.trim()).map(([key, value]) => ({ key, value }))
  return { reasons, result: {
    revision: { textEn: text(question.text.en), textVi: text(question.text.vi), unit: String(answer.unit ?? ""), choices: list(english), choicesVi: list(vietnamese) },
    correctChoice: Array.isArray(answer.correct) ? answer.correct.join(", ") : String(answer.correct ?? ""), correctValue: "",
    explanation: { en: text(question.explanation?.en), vi: text(question.explanation?.vi) }, model: "",
  } }
}

async function translateQuestion(
  root: string, target: TranslateChoicesTarget, questionId: string, runtime: AiMigrationRuntime,
  validatePreview: DynamicPreviewValidator | undefined, sessionKey: string,
): Promise<Outcome> {
  const before = await withGroupedContentV3(root, () => loadContentV2Question(root, target.topicId, target.quizId, questionId))
  const plan = choicesPlanOf(before)
  if (plan.kind === "done") {
    if (!mayMissDynamicOptions(before)) return { status: "unchanged" }
    const { choices_vn: _added, ...previousAnswer } = before.answer as Record<string, unknown>
    return { status: "unchanged", ...await addDynamicOptions(before, previousAnswer as CompetitionQuestionV2["answer"], before) }
  }
  if (before.type !== "competition-question") return { status: "unchanged" }
  const record = questionRecord(before)
  const imagePaths = await withGroupedContentV3(root, () => questionImagePaths(root, target, record)).catch(() => [] as string[])
  let { choices, choices_vn } = plan
  const usedAi = plan.kind === "ai"
  const handOff = (question: QuizQuestionRecord, rejected?: RejectedAiProposal) => handOffRejected(runtime, root, target, questionId,
    { operation: "answer", instructions: "Give the answer options their text in English and Vietnamese.", question, ...(rejected ? { outcome: { rejected } } : {}) })
  if (plan.kind === "ai") {
    const ask = (problems?: string[]) => runtime.service.translateChoices({ question: record, translate: plan.translate, split: plan.split, imagePaths, problems })
    let output = await ask()
    let problems = vietnameseChoiceProblems(before.answer, plan, output, before.text.en)
    if (problems.length && !runtime.cancelled) {
      output = await ask(problems)
      problems = vietnameseChoiceProblems(before.answer, plan, output, before.text.en)
    }
    if (runtime.cancelled) return { status: "cancelled" }
    if (problems.length) {
      await handOff(record, refusedResult(before, plan, output, problems))
      return { status: "refused", usedAi, message: `${problems.join(" ")} Compare and apply the refused result in the question's AI conversation.` }
    }
    choices = { ...choices, ...Object.fromEntries(output.splits.map(item => [item.key, item.en.trim()])) }
    choices_vn = { ...choices_vn, ...Object.fromEntries([...output.splits, ...output.translations].map(item => [item.key, item.vi])) }
  }
  const answer = withPlannedChoices(before.answer, { choices, choices_vn })
  if (contentValuesEqual(before.answer, answer)) return { status: "unchanged", usedAi, message: "The options read the same in Vietnamese." }
  const proposed: CompetitionQuestionV2 = { ...before, answer }
  const saved = await withQuizWriteLock(target.topicId, target.quizId, () => withGroupedContentV3(root, async () => {
    const latest = await loadContentV2Question(root, target.topicId, target.quizId, questionId)
    if (!contentValuesEqual(before, latest) || latest.type !== "competition-question") return false
    const [topic, quiz] = await Promise.all([loadContentV2Topic(root, target.topicId), loadContentV2Quiz(root, target.topicId, target.quizId)])
    // tuanma's rule: a translation does not change the review status.
    await saveContentV2Question(root, topic, quiz, {
      ...latest, answer,
    }, undefined, { keepReview: true })
    return true
  }))
  if (!saved) return { status: "skipped", usedAi, message: "The question was edited while it was being translated, so nothing was saved." }
  // An older refused translation of this question is out of date now.
  await handOff(questionRecord(proposed))
  return { status: "translated", usedAi, ...await addDynamicOptions(before, before.answer, proposed) }

  async function addDynamicOptions(question: CompetitionQuestionV2, previousAnswer: CompetitionQuestionV2["answer"], translated: CompetitionQuestionV2): Promise<Pick<Outcome, "dynamic" | "message">> {
    if (runtime.cancelled || !question.dynamic) return {}
    if (!validatePreview) return { dynamic: "failed", message: "Dynamic preview validation is unavailable." }
    try {
      const imagePaths = await withGroupedContentV3(root, () => questionImagePaths(root, target, questionRecord(translated))).catch(() => [] as string[])
      const sync = await syncDynamicWithStatic({ root, topicId: target.topicId, quizId: target.quizId, quizTitle: target.title,
        questionId, service: runtime.service, validatePreview, imagePaths, sessionKey, answerChanged: true, optionsOnly: { previousAnswer },
        startFrom: dynamic => dynamicWithVietnameseChoices(dynamic, questionRecord({ ...question, answer: previousAnswer }) as ContestQuizQuestionRecord, questionRecord(translated) as ContestQuizQuestionRecord) })
      if (sync.status === "failed") return { dynamic: "failed", message: sync.message }
      return { ...(sync.status === "updated" ? { dynamic: "updated" as const } : {}) }
    } catch (cause) {
      if (runtime.cancelled) return {}
      if (isAiServiceUnavailableError(cause)) throw cause
      return { dynamic: "failed", message: cause instanceof Error ? cause.message : String(cause) }
    }
  }
}

const byQuestionNumber = (left: string, right: string) =>
  Number(left.match(/^q(\d+)/)?.[1] ?? 0) - Number(right.match(/^q(\d+)/)?.[1] ?? 0)

export async function runTranslateChoices(
  job: AiMigrationJob, runtime: AiMigrationRuntime, root: string,
  persist: () => Promise<void>, validatePreview?: DynamicPreviewValidator,
) {
  const request = storedTranslateChoicesRequest(job)
  const counts = translateChoicesCounts(job)
  const tasks = storedAiQuestionTasks(job)
  // Count every waiting quiz up front, so the job page can leave out quizzes with nothing to translate from the start.
  for (const target of request.quizzes) {
    if (runtime.cancelled) return
    const task = tasks.find(item => item.id === taskId(target))
    if (!task || task.status !== "pending" || task.total !== undefined) continue
    const plan = await quizChoicesPlan(root, target).catch(() => undefined)
    if (plan) task.total = plan.pending.length
  }
  await persist()
  for (const target of request.quizzes) {
    await waitWhilePaused(runtime)
    if (runtime.cancelled) return
    const task = tasks.find(item => item.id === taskId(target))
    if (!task || task.status !== "pending") continue
    startJobTask(task)
    job.currentQuestion = target.title
    await persist()
    const details: string[] = []
    const tally = { translated: 0, scriptOnly: 0, failed: 0 }
    try {
      const { questions, pending, skipReason } = await quizChoicesPlan(root, target)
      if (skipReason) details.push(skipReason)
      else counts.checked += questions.length
      const untouched = skipReason ? 0 : questions.length - pending.length
      counts.unchanged += untouched
      let unchanged = untouched
      task.total = pending.length
      task.completed = 0
      let next = 0
      let stopped = false
      const worker = async (workerIndex: number) => {
        while (!stopped && next < pending.length) {
          const question = pending[next++]
          await waitWhilePaused(runtime)
          if (runtime.cancelled) { stopped = true; return }
          job.currentQuestion = `${target.title} · ${question.id}`
          try {
            const outcome = await translateQuestion(root, target, question.id, runtime, validatePreview, `translate-choices:${target.topicId}/${target.quizId}:${workerIndex}`)
            if (outcome.status === "cancelled") { stopped = true; return }
            if (outcome.status === "translated") {
              counts.translated += 1; tally.translated += 1
              if (!outcome.usedAi) tally.scriptOnly += 1
              details.push(`${question.id} options translated.`)
            } else if (outcome.status === "refused") {
              counts.failed += 1; tally.failed += 1
              details.push(`${question.id} not translated: ${outcome.message}`)
            } else {
              counts.unchanged += 1; unchanged += 1
              if (outcome.message && !outcome.dynamic) details.push(`${question.id} unchanged. ${outcome.message}`)
            }
            if (outcome.dynamic === "updated") {
              counts.dynamicUpdated += 1
              if (outcome.status === "unchanged") details.push(`${question.id} dynamic version got the Vietnamese options.`)
            }
            if (outcome.dynamic === "failed") { counts.dynamicFailed += 1; details.push(`${question.id} dynamic version has no Vietnamese options yet: ${outcome.message ?? "Validation failed."}`) }
          } catch (cause) {
            if (runtime.cancelled) { stopped = true; return }
            // An unavailable AI service stops the whole job; the other workers finish their current question first.
            if (isAiServiceUnavailableError(cause)) { stopped = true; throw cause }
            counts.failed += 1
            tally.failed += 1
            details.push(`${question.id} failed: ${cause instanceof Error ? cause.message : String(cause)}`)
          }
          task.completed = (task.completed ?? 0) + 1
          await persist()
        }
      }
      const results = await Promise.allSettled(Array.from({ length: Math.min(questionConcurrency, pending.length) }, (_, index) => worker(index)))
      if (runtime.cancelled) return
      const rejected = results.find((result): result is PromiseRejectedResult => result.status === "rejected")
      if (rejected) throw rejected.reason
      details.sort(byQuestionNumber)
      counts.quizzes += 1
      job.processed += 1
      job.succeeded += 1
      task.resultRoute = await answerVerificationQuizRoute(root, target).catch(() => undefined)
      finishJobTask(task, tally.failed ? "failed" : "completed",
        [`${tally.translated} translated (${tally.scriptOnly} without AI) · ${unchanged} need nothing · ${tally.failed} failed`, ...details])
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
