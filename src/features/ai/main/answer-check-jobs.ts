import { promises as fs } from "node:fs"
import os from "node:os"
import path from "node:path"
import type { AiMigrationJob } from "../../../shared/domain/models.js"
import { aiCliProviderLabels, isAiCliProviderPreference, type AiCliProviderPreference } from "../../../shared/domain/ai-cli-provider.js"
import { loadContentV2Question } from "../../topics/repository/content-v2-repository.js"
import { withGroupedContentV3 } from "../../topics/repository/content-source.js"
import { createJobTask, finishJobTask, startJobTask } from "../../jobs/main/job-task-tracker.js"
import { aiRefusalReason, AiRefusedError, RefusalStreak } from "../domain/ai-refusals.js"
import { answerLabel, needsAnswerCheck, type AnswerCheck, type AnswerCheckProblem } from "../domain/answer-checks.js"
import { RejectedProposalError } from "../domain/rejected-proposal.js"
import { readableQuestionImages } from "./answer-check-images.js"
import { blindQuestion, isAnswerCheckable, loadCheckedQuestion, saveAnswerCheck } from "./answer-check-store.js"
import { storedAiQuestionTasks } from "./ai-question-job-report.js"
import type { AiMigrationRuntime } from "./ai-migration-runner.js"
import { isAiServiceUnavailableError } from "./ai-service-availability.js"
import { answerVerificationQuizRoute, questionImagePaths, quizQuestions, waitWhilePaused, type AnswerVerificationTarget } from "./answer-verification-jobs.js"

/**
 * "Check answers": solves every question of the chosen quizzes from its content alone and saves each solution as a
 * separate check. Its answer and explanations are applied and static and dynamic go back to unreviewed, unless both are
 * reviewed and the answer is the same: then the question stays as it is. A person compares all versions on the quiz's Checks tab and applies the best one.
 */
export interface AnswerCheckRequest { title: string; route: string; provider: AiCliProviderPreference; quizzes: AnswerVerificationTarget[] }
export interface AnswerCheckCounts { checked: number; agrees: number; applied: number; updated: number; replaced: number; suggested: number; contradicted: number; unusable: number; unsolved: number; skipped: number; failed: number }

const idPattern = /^[a-z][a-z0-9_-]*$/

export function parseAnswerCheckRequest(value: unknown): AnswerCheckRequest {
  const input = value && typeof value === "object" ? value as Record<string, unknown> : {}
  const quizzes = (Array.isArray(input.quizzes) ? input.quizzes : []) as Array<Record<string, unknown> | null>
  if (typeof input.title !== "string" || !input.title.trim() || typeof input.route !== "string"
    || !isAiCliProviderPreference(input.provider) || !quizzes.length
    || !quizzes.every(quiz => quiz && typeof quiz === "object" && idPattern.test(String(quiz.topicId))
      && idPattern.test(String(quiz.quizId)) && typeof quiz.title === "string"))
    throw new Error("Choose at least one quiz and a provider to check answers.")
  const unique = new Map((quizzes as unknown as AnswerVerificationTarget[]).map(({ topicId, quizId, title }) =>
    [`${topicId}/${quizId}`, { topicId, quizId, title: title.trim() || quizId }]))
  return { title: input.title.trim(), route: input.route, provider: input.provider, quizzes: [...unique.values()] }
}

export const answerCheckTaskId = (target: Pick<AnswerVerificationTarget, "topicId" | "quizId">) => `check-${target.topicId}-${target.quizId}`

const emptyCounts = (): AnswerCheckCounts => ({ checked: 0, agrees: 0, applied: 0, updated: 0, replaced: 0, suggested: 0, contradicted: 0, unusable: 0, unsolved: 0, skipped: 0, failed: 0 })

export function answerCheckContext(request: AnswerCheckRequest): Record<string, unknown> {
  return {
    checkAnswers: { title: request.title, route: request.route, provider: request.provider },
    checkTargets: request.quizzes,
    checkCounts: emptyCounts(),
    jobTasks: request.quizzes.map(quiz => createJobTask(answerCheckTaskId(quiz), quiz.title)),
  }
}

export function storedAnswerCheckRequest(job: AiMigrationJob): AnswerCheckRequest {
  return parseAnswerCheckRequest({ ...(job.context.checkAnswers as Record<string, unknown> ?? {}), quizzes: job.context.checkTargets })
}

export function answerCheckCounts(job: AiMigrationJob): AnswerCheckCounts {
  const stored = (job.context.checkCounts ?? {}) as Partial<AnswerCheckCounts>
  const counts = emptyCounts()
  for (const key of Object.keys(counts) as Array<keyof AnswerCheckCounts>) counts[key] = Number(stored[key]) || 0
  job.context.checkCounts = counts
  return counts
}

/** Questions of one quiz solved at the same time. */
const questionConcurrency = 3

const loadQuestion = (root: string, target: AnswerVerificationTarget, questionId: string) => withGroupedContentV3(root, async () => {
  const question = await loadContentV2Question(root, target.topicId, target.quizId, questionId)
  return isAnswerCheckable(question) ? loadCheckedQuestion(root, target, question) : undefined
})

/** Solves one question without its saved answer and saves the solution. Returns false when the job was cancelled. */
async function checkQuestion(root: string, target: AnswerVerificationTarget, questionId: string, job: AiMigrationJob, runtime: AiMigrationRuntime) {
  const loaded = await loadQuestion(root, target, questionId)
  if (!loaded) return true
  const question = blindQuestion(loaded.question)
  const imagePaths = await withGroupedContentV3(root, () => questionImagePaths(root, target, question, loaded.sharedContext))
  const imageDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-answer-check-"))
  const { result, refused } = await readableQuestionImages(imagePaths, imageDirectory).then(readable => runtime.service.answerStaticQuestion({
    question, imagePaths: readable,
    context: {
      ...(loaded.sharedContext ? { sharedContext: loaded.sharedContext } : {}),
      // Only the attached data: with file access the AI could open the saved answer.
      sourceOnly: true, answerCheck: true, title: target.title,
    },
  })).then(solution => ({ result: solution, refused: false }), (cause: unknown) => {
    // A result the solver refused is still kept with the question's checks.
    if (cause instanceof RejectedProposalError) return { result: cause.rejected.result, refused: true }
    throw cause
  }).finally(() => fs.rm(imageDirectory, { recursive: true, force: true }))
  if (runtime.cancelled) return false
  await saveAnswerCheck(root, target, loaded, job.id, result, refused)
  return true
}

const problemText: Record<AnswerCheckProblem, string> = {
  answer: "the AI gave no answer",
  option: "the question has no such option",
  values: "the answer does not fit the question's inputs",
  explanation: "its explanation does not reach its answer",
  incomplete: "an explanation is missing",
}

function checkDetail(questionId: string, check: AnswerCheck) {
  if (check.outcome === "unsolved") return `${questionId} could not be solved: ${(check.note ?? "").replace(/\s+/g, " ").slice(0, 300)}`
  const doubt = (check.doubt ?? "").replace(/\s+/g, " ").slice(0, 300)
  const note = doubt ? ` The AI has a doubt: ${doubt}` : ""
  if (check.outcome === "kept") return `${questionId} was edited meanwhile, so the result (${check.correctChoice || check.correctValue}) was only saved.${note}`
  if (check.outcome === "updated") return `${questionId} has the same answer (${answerLabel(check.previous.correct)}) and a new explanation, but it is not confirmed.${note || " It came from an earlier check and is not reviewed yet."}`
  if (check.outcome === "contradicted") return `${questionId} is unchanged (${answerLabel(check.previous.correct)}): the AI answered ${check.contradiction?.picked}, but its explanation reaches ${check.contradiction?.stated}.${note}`
  if (check.outcome === "unusable") {
    const answer = [check.correctChoice, check.correctValue].filter(Boolean).join(" · ")
    return `${questionId} is unchanged (${answerLabel(check.previous.correct)}): ${problemText[check.problem ?? "values"]}${answer ? ` (AI answer: ${answer})` : ""}. The result was only saved.${note}`
  }
  if (check.outcome === "suggested") return `${questionId} is unchanged (${answerLabel(check.previous.correct)}); suggested answer: ${check.correctChoice || check.correctValue}.${note}`
  if (check.outcome === "replaced") return `${questionId} replaced: ${answerLabel(check.previous.correct) || "no answer"} → ${check.correctChoice || check.correctValue}.${note}`
  return `${questionId} has the same answer (${answerLabel(check.previous.correct)}).${note}`
}

async function checkQuiz(job: AiMigrationJob, target: AnswerVerificationTarget, runtime: AiMigrationRuntime, root: string, persist: () => Promise<void>, refusals: RefusalStreak) {
  const task = storedAiQuestionTasks(job).find(item => item.id === answerCheckTaskId(target))!
  const loaded = await withGroupedContentV3(root, async () => Promise.all((await quizQuestions(root, target))
    .filter(isAnswerCheckable).map(question => loadCheckedQuestion(root, target, question))))
  // After a pause or restart, questions this job already solved are done and not solved a second time.
  const mine = loaded.filter(item => item.checks.some(check => check.jobId === job.id)).map(item => item.question.id)
  const pending = loaded.filter(item => !mine.includes(item.question.id)
    && needsAnswerCheck(item.question.answer, item.contentHash, item.checks)).map(item => item.question.id)
  task.total = mine.length + pending.length
  task.completed = mine.length
  await persist()
  const failures: Array<{ questionId: string; error: AiMigrationJob["errors"][number] }> = []
  let next = 0
  let stopped = false
  let refused: AiRefusedError | undefined
  const worker = async () => {
    while (!stopped && next < pending.length) {
      await waitWhilePaused(runtime)
      if (stopped || runtime.cancelled) return
      const questionId = pending[next++]
      job.currentQuestion = `${target.title} · ${questionId}`
      try {
        if (!await checkQuestion(root, target, questionId, job, runtime)) return
        if (!refused) refusals.add(questionId)
      } catch (cause) {
        if (runtime.cancelled) return
        // An unavailable AI service stops the whole job; the other workers finish their current question first.
        if (isAiServiceUnavailableError(cause)) { stopped = true; throw cause }
        const message = cause instanceof Error ? cause.message : String(cause)
        // The AI refuses question after question: the rest stays unsent, and a retry picks it up.
        if (refused && aiRefusalReason(message)) return
        if (!refused && refusals.add(questionId, message)) {
          stopped = true
          const provider = job.aiProviders?.at(-1)
          refused = new AiRefusedError(provider && aiCliProviderLabels[provider], refusals.reason!, refusals.questions.length, message)
          // The refused questions of this quiz were not checked either, so they don't count as failed one by one.
          const dropped = failures.filter(failure => refusals.questions.includes(failure.questionId))
          for (const failure of dropped) failures.splice(failures.indexOf(failure), 1)
          job.errors = job.errors.filter(error => !dropped.some(failure => failure.error === error))
          task.completed = (task.completed ?? 0) - dropped.length
          return
        }
        const error = { questionNo: `${target.title} · ${questionId}`, message }
        failures.push({ questionId, error })
        job.errors.push(error)
      }
      task.completed = (task.completed ?? 0) + 1
      await persist()
    }
  }
  const runs = await Promise.allSettled(Array.from({ length: Math.min(questionConcurrency, pending.length) }, worker))
  if (runtime.cancelled) return
  const rejected = runs.find((result): result is PromiseRejectedResult => result.status === "rejected")
  if (rejected) throw rejected.reason
  const results = (await Promise.all([...mine, ...pending].map(async questionId =>
    ((await loadQuestion(root, target, questionId))?.checks ?? []).filter(check => check.jobId === job.id).slice(-1)
      .map(check => ({ questionId, check }))))).flat()
  const tally = (outcome: AnswerCheck["outcome"]) => results.filter(item => item.check.outcome === outcome).length
  const skipped = loaded.length - mine.length - pending.length
  const counts = answerCheckCounts(job)
  counts.checked += results.length
  counts.agrees += tally("agrees")
  counts.applied += tally("applied")
  counts.updated += tally("updated")
  counts.replaced += tally("replaced")
  counts.suggested += tally("suggested")
  counts.contradicted += tally("contradicted")
  counts.unusable += tally("unusable")
  counts.unsolved += tally("unsolved")
  counts.skipped += skipped
  counts.failed += failures.length
  task.resultRoute = await answerVerificationQuizRoute(root, target).then(route => route.replace(/\?.*$/, "?tab=checks"), () => undefined)
  finishJobTask(task, failures.length || refused ? "failed" : "completed", [
    `${tally("replaced")} replaced · ${tally("suggested")} suggested · ${tally("contradicted")} not used (explanation reaches another answer) · ${tally("applied")} confirmed and applied · ${tally("updated")} applied, not confirmed · ${tally("agrees")} confirmed, unchanged · ${tally("unusable")} can't be used · ${tally("unsolved")} unsolved · ${skipped} skipped · ${failures.length} failed`,
    ...results.filter(item => item.check.doubt || !["agrees", "applied"].includes(item.check.outcome)).map(item => checkDetail(item.questionId, item.check)),
    ...failures.map(({ questionId, error }) => `${questionId} failed: ${error.message}`),
    ...(refused ? [refused.message] : []),
  ])
  if (refused) throw refused
  if (failures.length) job.failed += 1
  else job.succeeded += 1
}

export async function runAnswerChecks(job: AiMigrationJob, runtime: AiMigrationRuntime, root: string, persistJob: () => Promise<void>) {
  // Parallel questions share one job file, so saves go out one after another.
  let queue: Promise<void> = Promise.resolve()
  const persist = () => (queue = queue.catch(() => undefined).then(persistJob))
  const refusals = new RefusalStreak()
  for (const target of storedAnswerCheckRequest(job).quizzes) {
    await waitWhilePaused(runtime)
    if (runtime.cancelled) return
    const task = storedAiQuestionTasks(job).find(item => item.id === answerCheckTaskId(target))
    if (!task || task.status !== "pending") continue
    startJobTask(task)
    job.currentQuestion = target.title
    await persist()
    try {
      await checkQuiz(job, target, runtime, root, persist, refusals)
      if (runtime.cancelled) return
    } catch (cause) {
      if (runtime.cancelled) return
      if (cause instanceof AiRefusedError || isAiServiceUnavailableError(cause)) throw cause
      const message = cause instanceof Error ? cause.message : String(cause)
      job.failed += 1
      job.errors.push({ questionNo: target.title, message })
      finishJobTask(task, "failed", [message])
    }
    job.processed += 1
    await persist()
  }
}
