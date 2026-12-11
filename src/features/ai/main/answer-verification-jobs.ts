import { promises as fs } from "node:fs"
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
import { withGroupedContentV3 } from "../../topics/repository/content-source.js"
import {
  contentQuizDirectory, contentTopicDirectory, loadContentV2Question, loadContentV2Quiz, loadContentV2Topic, saveContentV2Question,
} from "../../topics/repository/content-v2-repository.js"
import { createJobTask, finishJobTask, startJobTask } from "../../jobs/main/job-task-tracker.js"
import { storedAiQuestionTasks } from "./ai-question-job-report.js"
import type { AiMigrationRuntime } from "./ai-migration-runner.js"
import { isAiServiceUnavailableError } from "./ai-service-availability.js"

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

export interface AnswerVerificationCounts { checked: number; verified: number; fixed: number; failed: number; skipped: number }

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

export function answerVerificationContext(request: AnswerVerificationRequest): Record<string, unknown> {
  return {
    verifyAnswers: { title: request.title, route: request.route, provider: request.provider, scope: request.scope },
    verifyTargets: request.quizzes,
    verifyCounts: { checked: 0, verified: 0, fixed: 0, failed: 0, skipped: 0 } satisfies AnswerVerificationCounts,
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
  const counts = { checked: 0, verified: 0, fixed: 0, failed: 0, skipped: 0 }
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

function questionRecord(question: CompetitionQuestionV2): QuizQuestionRecord {
  const match = question.id.match(/^q(\d+)$/i)
  return {
    question_no: Number(match?.[1] ?? question.order + 1),
    category: question.category,
    text_en: question.text.en,
    text_vn: question.text.vi,
    image_datas: question.assets,
    answer: question.answer,
    explanation: question.explanation,
    ...(question.aiInstruction ? { aiInstruction: question.aiInstruction } : {}),
  } as QuizQuestionRecord
}

function isCheckable(question: ContentV2Question): question is CompetitionQuestionV2 {
  if (question.type !== "competition-question" || question.src) return false
  const answer = question.answer as Record<string, unknown> | undefined
  return Boolean(answer && typeof answer === "object" && !Array.isArray(answer))
}

async function quizQuestions(root: string, target: AnswerVerificationTarget) {
  const directory = path.join(contentQuizDirectory(root, target.topicId, target.quizId), "questions")
  const names = (await fs.readdir(directory).catch(() => [] as string[])).filter(name => name.endsWith(".json"))
  const questions = await Promise.all(names.map(name => loadContentV2Question(root, target.topicId, target.quizId, name.slice(0, -5))))
  return questions.sort((left, right) => left.order - right.order)
}

async function questionImagePaths(root: string, target: AnswerVerificationTarget, record: QuizQuestionRecord) {
  const references: string[] = []
  const collect = (value: unknown) => {
    if (typeof value === "string") {
      if (value.startsWith("asset:")) references.push(value)
      else references.push(...inlineImageAssetReferences(value))
    } else if (Array.isArray(value)) value.forEach(collect)
    else if (value && typeof value === "object") Object.values(value).forEach(collect)
  }
  collect([record.image_datas, record.text_en, record.text_vn, (record.answer as { choices?: unknown } | undefined)?.choices])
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

type QuestionOutcome = { status: "verified" | "fixed" | "skipped" | "failed" | "cancelled"; message?: string }

async function verifyQuestion(
  root: string,
  target: AnswerVerificationTarget,
  questionId: string,
  runtime: AiMigrationRuntime,
): Promise<QuestionOutcome> {
  const before = await withGroupedContentV3(root, () => loadContentV2Question(root, target.topicId, target.quizId, questionId))
  if (!isCheckable(before)) return { status: "skipped" }
  const record = questionRecord(before)
  try {
    const imagePaths = await withGroupedContentV3(root, () => questionImagePaths(root, target, record))
    const result = await runtime.service.answerStaticQuestion({
      question: record,
      imagePaths,
      comment: verifyStaticAnswerCommand.name,
      context: {
        contestId: target.topicId,
        quizId: target.quizId,
        title: target.title,
        commandInstruction: verifyStaticAnswerCommand.instruction,
        conversationMode: false,
        questionDataOnly: true,
      },
    })
    if (runtime.cancelled) return { status: "cancelled" }
    const checked = applyAiAnswer(record as ContestQuizQuestionRecord, result)
    const proposed: CompetitionQuestionV2 = {
      ...before,
      answer: checked.answer as CompetitionQuestionV2["answer"],
      explanation: checked.explanation as CompetitionQuestionV2["explanation"],
    }
    if (contentValuesEqual(staticReviewSnapshot(before), staticReviewSnapshot(proposed))) return { status: "verified" }
    return await withGroupedContentV3(root, async () => {
      const latest = await loadContentV2Question(root, target.topicId, target.quizId, questionId)
      if (!isCheckable(latest) || !contentValuesEqual(staticReviewSnapshot(before), staticReviewSnapshot(latest)))
        return { status: "skipped" as const, message: "The question was edited while it was being checked, so the fix was not saved." }
      const [topic, quiz] = await Promise.all([loadContentV2Topic(root, target.topicId), loadContentV2Quiz(root, target.topicId, target.quizId)])
      // Saving records a static review history entry and marks the static review as pending.
      await saveContentV2Question(root, topic, quiz, { ...latest, answer: proposed.answer, explanation: proposed.explanation })
      return { status: "fixed" as const, message: result.aiResponse?.replace(/\s+/g, " ").slice(0, 400) }
    })
  } catch (cause) {
    if (runtime.cancelled) return { status: "cancelled" }
    if (isAiServiceUnavailableError(cause)) throw cause
    return { status: "failed", message: cause instanceof Error ? cause.message : String(cause) }
  }
}

async function waitWhilePaused(runtime: AiMigrationRuntime) {
  if (runtime.paused) await new Promise<void>(resolve => { runtime.resume = resolve })
  runtime.resume = undefined
}

/** Runs /verify-answer on every selected static question, one quiz task at a time, saving fixes as pending static reviews. */
export async function runAnswerVerification(
  job: AiMigrationJob,
  runtime: AiMigrationRuntime,
  root: string,
  persist: () => Promise<void>,
) {
  const request = storedAnswerVerificationRequest(job)
  const counts = answerVerificationCounts(job)
  const done = new Set(Array.isArray(job.context.verifyDone) ? job.context.verifyDone.map(String) : [])
  const tasks = storedAiQuestionTasks(job)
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
    const details = task.details.filter(detail => !/^\d+ verified · \d+ fixed/.test(detail))
    const tally = { verified: 0, fixed: 0, failed: 0 }
    for (const question of selected) {
      const key = `${target.topicId}/${target.quizId}/${question.id}`
      if (done.has(key)) continue
      await waitWhilePaused(runtime)
      if (runtime.cancelled) return
      job.currentQuestion = `${target.title} · ${question.id}`
      await persist()
      const outcome = await verifyQuestion(root, target, question.id, runtime)
      if (outcome.status === "cancelled") return
      counts.checked += 1
      if (outcome.status === "verified") { counts.verified += 1; tally.verified += 1 }
      if (outcome.status === "fixed") { counts.fixed += 1; tally.fixed += 1; details.push(`${question.id} fixed${outcome.message ? `: ${outcome.message}` : "."}`) }
      if (outcome.status === "skipped") { counts.skipped += 1; if (outcome.message) details.push(`${question.id} skipped: ${outcome.message}`) }
      if (outcome.status === "failed") {
        counts.failed += 1; tally.failed += 1
        details.push(`${question.id} failed: ${outcome.message ?? "AI check failed."}`)
        job.errors.push({ questionNo: `${target.title} · ${question.id}`, message: outcome.message ?? "AI check failed." })
      }
      done.add(key)
      job.context.verifyDone = [...done]
      task.completed = (task.completed ?? 0) + 1
      task.details = details
      await persist()
    }
    const failed = details.some(detail => / failed: /.test(detail))
    finishJobTask(task, failed ? "failed" : "completed", [
      selected.length ? `${tally.verified} verified · ${tally.fixed} fixed · ${tally.failed} failed` : "No questions to check.",
      ...details,
    ])
    await persist()
  }
}
