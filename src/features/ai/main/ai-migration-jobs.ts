import { promises as fs } from "node:fs"
import { randomUUID } from "node:crypto"
import path from "node:path"
import type { AiMigrationJob, AiMigrationJobsSnapshot, ContestQuizQuestionRecord, QuizAiMigrationJob, QuizQuestionRecord } from "../../../shared/domain/models.js"
import { withQuestionStatus } from "../../../features/quiz-editor/domain/question-status.js"
import { questionContainsImages } from "../../../features/quiz-editor/domain/question-images.js"
import { loadQuizQuestions, saveQuizQuestion } from "../../quiz-editor/repository/quiz-questions.js"
import { LocalAiService, type LocalAiConfiguration } from "./local-ai.js"
import { isBulkCodexQuestionCandidate, codexQuestionGeneratorMarker } from "../domain/bulk-question-generation.js"
import type { ContentV2Question } from "../../topics/domain/content-v2.js"
import { loadContentV2Question, loadContentV2Quiz, loadContentV2Topic, saveContentV2Question } from "../../topics/repository/content-v2-repository.js"
import { currentQuizBuilderApiVersion } from "../../../shared/domain/models.js"
import { compileDynamicQuestion } from "./dynamic-question-compiler.js"
import { createJobTask, finishJobTask, finishPendingJobTasks, resetInterruptedJobTasks } from "../../jobs/main/job-task-tracker.js"
import { ensureAiQuestionTasks, storedAiQuestionTasks } from "./ai-question-job-report.js"
import { discoverTopicAiTargets, eligibleTopicAiTargets, quizAiTarget, runQuizAiMigration, runTopicAiMigration, storedTopicAiTargets, topicQuizTaskId, type AiMigrationRuntime, type AiQuizTarget, type AiQuestionProcessResult } from "./ai-migration-runner.js"
import { isAiServiceUnavailableError } from "./ai-service-availability.js"
import { createJobAiRuntime } from "./ai-job-cli-providers.js"
import { AutoResumeTimers, autoResumeAdoptWindowMs, liveUsageLimitResumeAt, usageLimitResumeAt } from "./usage-limit-auto-resume.js"
import type { RejectedHandOff } from "./rejected-hand-off.js"
import type { DynamicPreviewValidator } from "./dynamic-preview-validation.js"
import { answerVerificationContext, refreshAnswerVerificationRoutes, runAnswerVerification, storedAnswerVerificationRequest, type AnswerVerificationRequest } from "./answer-verification-jobs.js"
import { detectContextsContext, runDetectContexts, storedDetectContextsRequest, type DetectContextsRequest } from "./detect-contexts-jobs.js"
import { answerCheckContext, runAnswerChecks, storedAnswerCheckRequest, type AnswerCheckRequest } from "./answer-check-jobs.js"
import { convertLatexContext, runConvertLatex, storedConvertLatexRequest, type ConvertLatexRequest } from "./convert-latex-jobs.js"
import { fixSymbolsContext, runFixSymbols, storedFixSymbolsRequest, type FixSymbolsRequest } from "./fix-symbols-jobs.js"
import { runTranslateChoices, storedTranslateChoicesRequest, translateChoicesContext, type TranslateChoicesRequest } from "./translate-choices-jobs.js"
import { dynamicConversionContext, dynamicConversionRetryRequest, hasDynamicConversionRedo, refreshDynamicConversionRoutes, runDynamicConversion, storedDynamicConversionRequest, type DynamicConversionRequest } from "./dynamic-conversion-jobs.js"
import { overlappingConversionHandled } from "./dynamic-conversion-coordination.js"

interface StoredState { concurrency: number; jobs: AiMigrationJob[] }

export class AiMigrationJobManager {
  private concurrency = 2
  private jobs: AiMigrationJob[] = []
  private runtimes = new Map<string, AiMigrationRuntime>()
  private loadPromise: Promise<void> | null = null
  private persistChain: Promise<void> = Promise.resolve()
  private readonly autoResumeTimers = new AutoResumeTimers(id => this.autoResume(id))
  /** Set by the app: passes a refused result to the question's own AI conversation. */
  handOffRejected?: (item: RejectedHandOff) => Promise<string | undefined>
  constructor(
    private readonly userDataPath: string,
    private readonly aiConfiguration: LocalAiConfiguration,
    private readonly repositoryRoot?: () => Promise<string>,
    /** Checks dynamic code in the renderer; the answer verification job uses it to keep dynamic questions in sync. */
    private readonly validatePreview?: DynamicPreviewValidator,
  ) {}
  setProfile(profile: "thorough" | "fast") { this.aiConfiguration.profile = profile }
  private get filePath() { return path.join(this.userDataPath, "ai-migration-jobs.json") }

  private ensureLoaded() {
    this.loadPromise ??= this.load()
    return this.loadPromise
  }

  private async load() {
    try {
      const stored = JSON.parse(await fs.readFile(this.filePath, "utf8")) as StoredState
      this.concurrency = Math.max(1, Math.min(4, Number(stored.concurrency) || 2))
      this.jobs = Array.isArray(stored.jobs) ? stored.jobs.slice(0, 50).map(job => {
        ensureAiQuestionTasks(job)
        if (!["queued", "running"].includes(job.status)) return job
        resetInterruptedJobTasks(storedAiQuestionTasks(job))
        return { ...job, status: "queued" as const, currentQuestion: undefined, finishedAt: undefined }
      }) : []
    } catch { this.jobs = [] }
    for (const job of this.jobs) {
      this.adoptUsageLimitFailure(job)
      if (job.status === "paused" && job.autoResumeAt) this.autoResumeTimers.set(job.id, job.autoResumeAt)
    }
    if (this.repositoryRoot) {
      const root = await this.repositoryRoot().catch(() => undefined)
      if (root) for (const job of this.jobs.filter(item => item.scope === "verify-answers"))
        await refreshAnswerVerificationRoutes(job, root).catch(() => undefined)
      if (root) for (const job of this.jobs.filter(item => item.scope === "convert-dynamic"))
        await refreshDynamicConversionRoutes(job, root).catch(() => undefined)
    }
    await this.persist()
    // Backfill old global history into each quiz so migration state travels with
    // the repository even when it is opened on another machine.
    await Promise.allSettled(this.jobs.map(job => this.persistQuizJob(job)))
    this.schedule()
  }

  private async persist() {
    const contents = JSON.stringify({ concurrency: this.concurrency, jobs: this.jobs.slice(0, 50) }, null, 2)
    this.persistChain = this.persistChain.then(async () => {
      await fs.mkdir(this.userDataPath, { recursive: true })
      await fs.writeFile(this.filePath, contents, "utf8")
    })
    await this.persistChain
  }

  private jobArtifactPath(job: AiMigrationJob) {
    if (job.scope === "verify-answers" || job.scope === "convert-dynamic" || job.scope === "detect-contexts" || job.scope === "convert-latex" || job.scope === "translate-choices" || job.scope === "fix-symbols" || job.scope === "check-answers") return null
    if (job.scope === "all-topics") return path.join(job.manifestPath, "ai-migration-all-topics-job.json")
    return path.join(
      path.dirname(job.manifestPath),
      job.scope === "topic" ? "ai-migration-topic-job.json" : "ai-migration-job.json",
    )
  }

  private async persistQuizJob(job: AiMigrationJob) {
    const { manifestPath, context: _context, ...stored } = job
    const filePath = this.jobArtifactPath(job)
    if (!filePath) return
    await fs.writeFile(filePath, JSON.stringify(stored satisfies QuizAiMigrationJob, null, 2), "utf8")
  }

  private async persistJob(job: AiMigrationJob) {
    const tasks = storedAiQuestionTasks(job)
    if (tasks.length) {
      job.total = tasks.length
      job.processed = tasks.filter(task => ["completed", "failed", "cancelled", "skipped"].includes(task.status)).length
      job.succeeded = tasks.filter(task => task.status === "completed").length
      job.failed = tasks.filter(task => task.status === "failed").length
    }
    await this.persist()
    await this.persistQuizJob(job)
  }

  private snapshot(): AiMigrationJobsSnapshot { return { concurrency: this.concurrency, jobs: structuredClone(this.jobs) } }
  async list() { await this.ensureLoaded(); return this.snapshot() }

  async setConcurrency(value: number) {
    await this.ensureLoaded()
    this.concurrency = Math.max(1, Math.min(4, Math.trunc(value)))
    await this.persist(); this.schedule(); return this.snapshot()
  }

  private isContentV2(target: Pick<AiQuizTarget, "manifestPath">) {
    return target.manifestPath.split(path.sep).includes("content-v2") && path.basename(target.manifestPath) === "quiz.json"
  }

  private async contentV2Questions(target: Pick<AiQuizTarget, "contestId" | "quizId">) {
    if (!this.repositoryRoot) throw new Error("The content repository is not available.")
    const root = await this.repositoryRoot()
    const quizDirectory = path.join(root, "content-v2", "topics", target.contestId, "quizzes", target.quizId)
    const names = await fs.readdir(path.join(quizDirectory, "questions"))
    const questions = await Promise.all(names.filter(name => name.endsWith(".json")).map(name =>
      loadContentV2Question(root, target.contestId, target.quizId, name.slice(0, -5))))
    return questions.sort((left, right) => left.order - right.order)
  }

  private contentV2Record(question: ContentV2Question): QuizQuestionRecord | null {
    if (question.type !== "competition-question") return null
    const match = question.id.match(/^q(\d+)$/i)
    return {
      question_no: Number(match?.[1] ?? question.order + 1),
      category: question.category,
      text_en: question.text.en,
      text_vn: question.text.vi,
      image_datas: question.assets,
      answer: question.answer,
      explanation: question.explanation,
      source: question.source,
      solutions: question.solutions,
      feedback: question.feedback,
      ...(question.authoringMode === "reference" && question.reference
        ? { authoringMode: "reference", reference: question.reference }
        : question.dynamic
          ? { authoringMode: "advanced-dynamic", advancedDynamic: question.dynamic }
          : {}),
      ...(question.status === "reviewed" ? { status: "verified" } : question.status === "rejected" ? { status: "rejected" } : {}),
    }
  }

  private async loadRecords(target: AiQuizTarget) {
    if (!this.isContentV2(target)) return loadQuizQuestions(target.manifestPath)
    return (await this.contentV2Questions(target))
      .map(question => this.contentV2Record(question))
      .filter((question): question is QuizQuestionRecord => Boolean(question))
  }

  private async saveContentV2Result(target: AiQuizTarget, current: QuizQuestionRecord, result: Awaited<ReturnType<LocalAiService["createDynamicQuestionProposal"]>>) {
    if (!this.repositoryRoot) throw new Error("The content repository is not available.")
    const root = await this.repositoryRoot()
    const stored = (await this.contentV2Questions(target)).find(question =>
      String(this.contentV2Record(question)?.question_no) === String(current.question_no))
    if (!stored || stored.type !== "competition-question") throw new Error(`Question ${current.question_no} was not found.`)
    const dynamicRecord = {
      ...current,
      authoringMode: "advanced-dynamic",
      advancedDynamic: { ...current.advancedDynamic, ...result.proposal },
    } as QuizQuestionRecord
    const compiledJs = await compileDynamicQuestion(dynamicRecord as ContestQuizQuestionRecord)
    const [topic, quiz] = await Promise.all([
      loadContentV2Topic(root, target.contestId),
      loadContentV2Quiz(root, target.contestId, target.quizId),
    ])
    await saveContentV2Question(root, topic, quiz, {
      ...stored,
      status: "pending",
      authoringMode: "advanced-dynamic",
      reference: undefined,
      dynamic: {
        ...result.proposal,
        paramsGeneratorTs: result.proposal.paramsGeneratorTs.includes(codexQuestionGeneratorMarker)
          ? result.proposal.paramsGeneratorTs
          : `${codexQuestionGeneratorMarker}\n${result.proposal.paramsGeneratorTs}`,
        ...(compiledJs ? { compiledJs, quizBuilderApiVersion: currentQuizBuilderApiVersion } : {}),
      },
    })
  }

  async start(input: { manifestPath: string; context: Record<string, unknown> }) {
    await this.ensureLoaded()
    const quizId = String(input.context.quizId ?? "")
    const contestId = String(input.context.contestId ?? "")
    if (!quizId || !contestId || !path.isAbsolute(input.manifestPath)) throw new Error("Invalid quiz migration job.")
    const duplicate = this.jobs.find(job => ["queued", "running", "paused"].includes(job.status) && (
      (job.quizId === quizId && job.contestId === contestId)
      || (job.scope !== "quiz" && storedTopicAiTargets(job).some(target => target.contestId === contestId && target.quizId === quizId))
    ))
    if (duplicate) return duplicate
    const target: AiQuizTarget = {
      manifestPath: input.manifestPath,
      contestId,
      quizId,
      quizTitle: String(input.context.title ?? quizId),
      context: input.context,
    }
    const records = await this.loadRecords(target)
    const candidates = records.filter(isBulkCodexQuestionCandidate)
    const job: AiMigrationJob = {
      id: randomUUID(), scope: "quiz", contestId, quizId, quizTitle: target.quizTitle, manifestPath: input.manifestPath,
      context: {
        ...input.context,
        questionNumbers: candidates.map(record => String(record.question_no)),
        jobTasks: candidates.map(record => createJobTask(`question-${record.question_no}`, `Question ${record.question_no}`)),
      },
      status: "queued", total: candidates.length,
      processed: 0, succeeded: 0, failed: 0,
      skippedImages: records.filter(record => record.authoringMode !== "reference" && !record.advancedDynamic && questionContainsImages(record)).length,
      skippedVerified: 0,
      errors: [], createdAt: new Date().toISOString(),
    }
    this.jobs.unshift(job); await this.persistJob(job); this.schedule(); return structuredClone(job)
  }

  async startTopic(input: { topicId: string; title: string }) {
    await this.ensureLoaded()
    if (!this.repositoryRoot || !/^[a-z][a-z0-9_-]*$/.test(input.topicId))
      throw new Error("Invalid topic AI migration job.")
    const duplicate = this.jobs.find(job => ["queued", "running", "paused"].includes(job.status) && (
      (job.scope === "topic" && job.contestId === input.topicId)
      || (job.scope === "all-topics" && storedTopicAiTargets(job).some(target => target.contestId === input.topicId))
    ))
    if (duplicate) return structuredClone(duplicate)
    const root = await this.repositoryRoot()
    const plan = await discoverTopicAiTargets(root, input)
    const targets = await eligibleTopicAiTargets(plan.targets, target => this.loadRecords(target))
    const job: AiMigrationJob = {
      id: randomUUID(), scope: "topic", contestId: input.topicId, quizId: "", quizTitle: plan.title,
      manifestPath: plan.manifestPath,
      context: {
        topicId: input.topicId,
        title: plan.title,
        quizzes: targets,
        jobTasks: targets.map(target => createJobTask(topicQuizTaskId(target), target.quizTitle)),
      },
      status: "queued", total: targets.length, processed: 0, succeeded: 0, failed: 0,
      skippedImages: 0, skippedVerified: 0, errors: [], createdAt: new Date().toISOString(),
    }
    this.jobs.unshift(job)
    await this.persistJob(job)
    this.schedule()
    return structuredClone(job)
  }

  async startAllTopics(input: { topics: Array<{ topicId: string; title: string }> }) {
    await this.ensureLoaded()
    if (!this.repositoryRoot || !input.topics.length || input.topics.some(topic =>
      !/^[a-z][a-z0-9_-]*$/.test(topic.topicId) || !topic.title.trim()))
      throw new Error("Invalid all-topics AI migration job.")
    const duplicate = this.jobs.find(job => job.scope === "all-topics"
      && ["queued", "running", "paused"].includes(job.status))
    if (duplicate) return structuredClone(duplicate)
    const root = await this.repositoryRoot()
    const plans = await Promise.all(input.topics.map(topic => discoverTopicAiTargets(root, topic)))
    const activeTargets = new Set(this.jobs
      .filter(job => ["queued", "running", "paused"].includes(job.status))
      .flatMap(job => job.scope === "quiz"
        ? [`${job.contestId}/${job.quizId}`]
        : storedTopicAiTargets(job).map(target => `${target.contestId}/${target.quizId}`)))
    const availableTargets = plans.flatMap(plan => plan.targets)
      .filter(target => !activeTargets.has(`${target.contestId}/${target.quizId}`))
    const targets = await eligibleTopicAiTargets(availableTargets, target => this.loadRecords(target))
    const job: AiMigrationJob = {
      id: randomUUID(), scope: "all-topics", contestId: "", quizId: "", quizTitle: "All topics",
      manifestPath: path.join(root, "content-v2", "topics"),
      context: {
        topics: input.topics,
        quizzes: targets,
        jobTasks: targets.map(target => createJobTask(
          topicQuizTaskId(target),
          `${plans.find(plan => plan.targets.includes(target))?.title ?? target.contestId} · ${target.quizTitle}`,
        )),
      },
      status: "queued", total: targets.length, processed: 0, succeeded: 0, failed: 0,
      skippedImages: 0, skippedVerified: 0, errors: [], createdAt: new Date().toISOString(),
    }
    this.jobs.unshift(job)
    await this.persistJob(job)
    this.schedule()
    return structuredClone(job)
  }

  /** Queues one job that runs /verify-answer on every static question in the chosen V3 quizzes. */
  async startAnswerVerification(request: AnswerVerificationRequest) {
    await this.ensureLoaded()
    if (!this.repositoryRoot) throw new Error("The content repository is not available.")
    const root = await this.repositoryRoot()
    const job: AiMigrationJob = {
      id: randomUUID(), scope: "verify-answers", contestId: request.quizzes[0].topicId, quizId: "", quizTitle: request.title,
      manifestPath: path.join(root, "content-v3"),
      context: answerVerificationContext(request),
      status: "queued", total: request.quizzes.length, processed: 0, succeeded: 0, failed: 0,
      skippedImages: 0, skippedVerified: 0, errors: [], createdAt: new Date().toISOString(),
    }
    this.jobs.unshift(job)
    await this.persistJob(job)
    this.schedule()
    return structuredClone(job)
  }

  /** Queues one job that adds context questions to the chosen V3 quizzes and re-solves the questions that use them. */
  async startDetectContexts(request: DetectContextsRequest) {
    await this.ensureLoaded()
    if (!this.repositoryRoot) throw new Error("The content repository is not available.")
    const root = await this.repositoryRoot()
    const job: AiMigrationJob = {
      id: randomUUID(), scope: "detect-contexts", contestId: request.quizzes[0].topicId, quizId: "", quizTitle: request.title,
      manifestPath: path.join(root, "content-v3"),
      context: detectContextsContext(request),
      status: "queued", total: request.quizzes.length, processed: 0, succeeded: 0, failed: 0,
      skippedImages: 0, skippedVerified: 0, errors: [], createdAt: new Date().toISOString(),
    }
    this.jobs.unshift(job)
    await this.persistJob(job)
    this.schedule()
    return structuredClone(job)
  }

  /** Queues one job that formats the math in every question of the chosen V3 quizzes as LaTeX. */
  async startConvertLatex(request: ConvertLatexRequest) {
    await this.ensureLoaded()
    if (!this.repositoryRoot) throw new Error("The content repository is not available.")
    const root = await this.repositoryRoot()
    const job: AiMigrationJob = {
      id: randomUUID(), scope: "convert-latex", contestId: request.quizzes[0].topicId, quizId: "", quizTitle: request.title,
      manifestPath: path.join(root, "content-v3"),
      context: convertLatexContext(request),
      status: "queued", total: request.quizzes.length, processed: 0, succeeded: 0, failed: 0,
      skippedImages: 0, skippedVerified: 0, errors: [], createdAt: new Date().toISOString(),
    }
    this.jobs.unshift(job)
    await this.persistJob(job)
    this.schedule()
    return structuredClone(job)
  }

  /** Queues one job that corrects wrong symbols in the chosen V3 quizzes from their PDF pages, or returns the one already active for them. */
  async startFixSymbols(request: FixSymbolsRequest) {
    await this.ensureLoaded()
    if (!this.repositoryRoot) throw new Error("The content repository is not available.")
    const scopeOf = (quizzes: FixSymbolsRequest["quizzes"]) => quizzes.map(quiz => `${quiz.topicId}/${quiz.quizId}`).sort().join("|")
    const active = this.jobs.find(job => job.scope === "fix-symbols" && ["queued", "running", "paused"].includes(job.status)
      && scopeOf(storedFixSymbolsRequest(job).quizzes) === scopeOf(request.quizzes))
    if (active) return structuredClone(active)
    const root = await this.repositoryRoot()
    const job: AiMigrationJob = {
      id: randomUUID(), scope: "fix-symbols", contestId: request.quizzes[0].topicId, quizId: "", quizTitle: request.title,
      manifestPath: path.join(root, "content-v3"),
      context: fixSymbolsContext(request),
      status: "queued", total: request.quizzes.length, processed: 0, succeeded: 0, failed: 0,
      skippedImages: 0, skippedVerified: 0, errors: [], createdAt: new Date().toISOString(),
    }
    this.jobs.unshift(job)
    await this.persistJob(job)
    this.schedule()
    return structuredClone(job)
  }

  /** Queues one job that gives the answer options of the chosen V3 quizzes their Vietnamese text. */
  async startTranslateChoices(request: TranslateChoicesRequest) {
    await this.ensureLoaded()
    if (!this.repositoryRoot) throw new Error("The content repository is not available.")
    const root = await this.repositoryRoot()
    const job: AiMigrationJob = {
      id: randomUUID(), scope: "translate-choices", contestId: request.quizzes[0].topicId, quizId: "", quizTitle: request.title,
      manifestPath: path.join(root, "content-v3"),
      context: translateChoicesContext(request),
      status: "queued", total: request.quizzes.length, processed: 0, succeeded: 0, failed: 0,
      skippedImages: 0, skippedVerified: 0, errors: [], createdAt: new Date().toISOString(),
    }
    this.jobs.unshift(job)
    await this.persistJob(job)
    this.schedule()
    return structuredClone(job)
  }

  /** Queues one job that solves every question of the chosen V3 quizzes again and saves each solution as a check. */
  async startAnswerChecks(request: AnswerCheckRequest) {
    await this.ensureLoaded()
    if (!this.repositoryRoot) throw new Error("The content repository is not available.")
    const root = await this.repositoryRoot()
    const job: AiMigrationJob = {
      id: randomUUID(), scope: "check-answers", contestId: request.quizzes[0].topicId, quizId: "", quizTitle: request.title,
      manifestPath: path.join(root, "content-v3"),
      context: answerCheckContext(request),
      status: "queued", total: request.quizzes.length, processed: 0, succeeded: 0, failed: 0,
      skippedImages: 0, skippedVerified: 0, errors: [], createdAt: new Date().toISOString(),
    }
    this.jobs.unshift(job)
    await this.persistJob(job)
    this.schedule()
    return structuredClone(job)
  }

  /** Queues one job that converts every reviewed static question in the chosen V3 quizzes to a truly dynamic one. */
  async startDynamicConversion(request: DynamicConversionRequest) {
    await this.ensureLoaded()
    if (!this.repositoryRoot) throw new Error("The content repository is not available.")
    const root = await this.repositoryRoot()
    const job: AiMigrationJob = {
      id: randomUUID(), scope: "convert-dynamic", contestId: request.quizzes[0].topicId, quizId: "", quizTitle: request.title,
      manifestPath: path.join(root, "content-v3"),
      context: dynamicConversionContext(request),
      status: "queued", total: request.quizzes.length, processed: 0, succeeded: 0, failed: 0,
      skippedImages: 0, skippedVerified: 0, errors: [], createdAt: new Date().toISOString(),
    }
    this.jobs.unshift(job)
    await this.persistJob(job)
    this.schedule()
    return structuredClone(job)
  }

  async cancel(id: string) {
    await this.ensureLoaded()
    const job = this.jobs.find(item => item.id === id)
    if (!job || !["queued", "running", "paused"].includes(job.status)) return this.snapshot()
    this.clearAutoResume(job)
    const runtime = this.runtimes.get(id)
    if (runtime) { runtime.cancelled = true; runtime.paused = false; runtime.resume?.(); runtime.service.cancelDynamicQuestionAi() }
    job.status = "cancelled"; job.currentQuestion = undefined; job.finishedAt = new Date().toISOString()
    const activeTask = storedAiQuestionTasks(job).find(task => task.status === "running")
    if (!runtime && activeTask) finishJobTask(activeTask, "cancelled", activeTask.details, job.finishedAt)
    if (!runtime) finishPendingJobTasks(storedAiQuestionTasks(job), "skipped", job.finishedAt)
    await this.persistJob(job); this.schedule(); return this.snapshot()
  }

  async pause(id: string) {
    await this.ensureLoaded()
    const job = this.jobs.find(item => item.id === id)
    if (!job || !["queued", "running"].includes(job.status)) return this.snapshot()
    const runtime = this.runtimes.get(id)
    if (runtime) runtime.paused = true
    job.status = "paused"
    await this.persistJob(job)
    return this.snapshot()
  }

  async resume(id: string) {
    await this.ensureLoaded()
    const job = this.jobs.find(item => item.id === id)
    if (!job || job.status !== "paused") return this.snapshot()
    if (job.autoResumeAt) this.clearAutoResume(job)
    const runtime = this.runtimes.get(id)
    if (runtime) { runtime.paused = false; job.status = "running"; runtime.resume?.() }
    else job.status = "queued"
    await this.persistJob(job); this.schedule(); return this.snapshot()
  }

  async retry(id: string) {
    await this.ensureLoaded()
    const job = this.jobs.find(item => item.id === id)
    const retryable = ["failed", "cancelled"].includes(job?.status ?? "")
      || (job?.scope === "convert-dynamic" && job.status === "completed" && hasDynamicConversionRedo(job))
    if (!job || !retryable) return this.snapshot()
    if (job.scope === "verify-answers") await this.startAnswerVerification(storedAnswerVerificationRequest(job))
    else if (job.scope === "detect-contexts") await this.startDetectContexts(storedDetectContextsRequest(job))
    else if (job.scope === "check-answers") await this.startAnswerChecks(storedAnswerCheckRequest(job))
    else if (job.scope === "convert-latex") await this.startConvertLatex(storedConvertLatexRequest(job))
    else if (job.scope === "fix-symbols") await this.startFixSymbols(storedFixSymbolsRequest(job))
    else if (job.scope === "translate-choices") await this.startTranslateChoices(storedTranslateChoicesRequest(job))
    else if (job.scope === "convert-dynamic") await this.startDynamicConversion(dynamicConversionRetryRequest(job))
    else if (job.scope === "all-topics") {
      const topics = Array.isArray(job.context.topics) ? job.context.topics : []
      await this.startAllTopics({ topics: topics as Array<{ topicId: string; title: string }> })
    }
    else if (job.scope === "topic") await this.startTopic({ topicId: job.contestId, title: job.quizTitle })
    else await this.start({ manifestPath: job.manifestPath, context: job.context ?? { contestId: job.contestId, quizId: job.quizId, title: job.quizTitle } })
    return this.snapshot()
  }

  async delete(id: string) {
    await this.ensureLoaded()
    const job = this.jobs.find(item => item.id === id)
    if (!job || ["queued", "running", "paused"].includes(job.status)) return this.snapshot()
    this.jobs = this.jobs.filter(item => item.id !== id)
    const artifact = this.jobArtifactPath(job)
    if (artifact) await fs.unlink(artifact).catch(() => undefined)
    await this.persist()
    return this.snapshot()
  }

  async clearFinished() {
    await this.ensureLoaded()
    const finished = this.jobs.filter(job => !["queued", "running", "paused"].includes(job.status))
    this.jobs = this.jobs.filter(job => ["queued", "running", "paused"].includes(job.status))
    await Promise.all(finished.map(job => {
      const artifact = this.jobArtifactPath(job)
      return artifact ? fs.unlink(artifact).catch(() => undefined) : undefined
    }))
    await this.persist()
    return this.snapshot()
  }

  private schedule() {
    const capacity = this.concurrency - this.runtimes.size
    if (capacity <= 0) return
    for (const job of this.jobs.filter(item => item.status === "queued").slice(0, capacity)) void this.run(job, job.context ?? { contestId: job.contestId, quizId: job.quizId, title: job.quizTitle })
  }

  private async processQuestion(
    job: AiMigrationJob,
    target: AiQuizTarget,
    runtime: AiMigrationRuntime,
    questionNo: string,
  ): Promise<AiQuestionProcessResult> {
    const latest = (await this.loadRecords(target)).find(record => String(record.question_no) === questionNo)
    if (!latest || !isBulkCodexQuestionCandidate(latest)) {
      if (latest && !latest.advancedDynamic && questionContainsImages(latest)) job.skippedImages += 1
      return { status: "skipped" }
    }
    const startedAt = Date.now()
    try {
      const result = await runtime.service.createDynamicQuestionProposal({
        question: latest,
        context: target.context,
        provider: "cli",
      })
      if (runtime.cancelled) return { status: "cancelled" }
      const current = (await this.loadRecords(target)).find(record => String(record.question_no) === questionNo)
      if (!current) return { status: "skipped" }
      const proposal = result.proposal
      if (this.isContentV2(target)) await this.saveContentV2Result(target, current, result)
      else await saveQuizQuestion(target.manifestPath, withQuestionStatus({
        ...current,
        authoringMode: "advanced-dynamic",
        advancedDynamic: {
          ...current.advancedDynamic,
          paramsGeneratorTs: proposal.paramsGeneratorTs,
          questionGeneratorTs: proposal.questionGeneratorTs,
          originParamsTs: proposal.originParamsTs,
          explanationGeneratorTs: proposal.explanationGeneratorTs,
        },
        aiResponse: { ...result, generatedAt: new Date().toISOString(), processingTimeMs: Date.now() - startedAt },
      } as QuizQuestionRecord, "pending"))
      return { status: "completed" }
    } catch (cause) {
      if (runtime.cancelled) return { status: "cancelled" }
      if (isAiServiceUnavailableError(cause)) throw cause
      return { status: "failed", message: cause instanceof Error ? cause.message : String(cause) }
    }
  }

  private async run(job: AiMigrationJob, _context: Record<string, unknown>) {
    const provider = job.scope === "verify-answers" ? storedAnswerVerificationRequest(job).provider
      : job.scope === "convert-dynamic" ? storedDynamicConversionRequest(job).provider
      : job.scope === "detect-contexts" ? storedDetectContextsRequest(job).provider
      : job.scope === "check-answers" ? storedAnswerCheckRequest(job).provider
      : job.scope === "convert-latex" ? storedConvertLatexRequest(job).provider
      : job.scope === "fix-symbols" ? storedFixSymbolsRequest(job).provider
      : job.scope === "translate-choices" ? storedTranslateChoicesRequest(job).provider : undefined
    const { service, createCliProvider } = createJobAiRuntime(job,
      provider ? { ...this.aiConfiguration, cliProvider: () => provider } : this.aiConfiguration,
      () => this.persistJob(job))
    const runtime: AiMigrationRuntime = { service, cancelled: false, paused: false,
      handOffRejected: async item => this.handOffRejected?.({ ...item, jobId: job.id }) }
    this.runtimes.set(job.id, runtime); job.status = "running"; job.startedAt = new Date().toISOString(); await this.persistJob(job)
    try {
      const dependencies = {
        loadRecords: (target: AiQuizTarget) => this.loadRecords(target),
        processQuestion: (target: AiQuizTarget, questionNo: string) =>
          this.processQuestion(job, target, runtime, questionNo),
        persist: () => this.persistJob(job),
      }
      if (job.scope === "convert-dynamic")
        await runDynamicConversion(job, runtime, await this.repositoryRoot!(), dependencies.persist, this.validatePreview,
          questionKey => overlappingConversionHandled(job, this.jobs, questionKey))
      else if (job.scope === "check-answers")
        await runAnswerChecks(job, runtime, await this.repositoryRoot!(), dependencies.persist)
      else if (job.scope === "convert-latex")
        await runConvertLatex(job, runtime, await this.repositoryRoot!(), dependencies.persist, this.validatePreview)
      else if (job.scope === "fix-symbols")
        await runFixSymbols(job, runtime, await this.repositoryRoot!(), dependencies.persist, this.validatePreview)
      else if (job.scope === "translate-choices")
        await runTranslateChoices(job, runtime, await this.repositoryRoot!(), dependencies.persist, this.validatePreview)
      else if (job.scope === "detect-contexts")
        await runDetectContexts(job, runtime, await this.repositoryRoot!(), createCliProvider(), dependencies.persist, this.validatePreview)
      else if (job.scope === "verify-answers")
        await runAnswerVerification(job, runtime, await this.repositoryRoot!(), dependencies.persist, this.validatePreview)
      else if (job.scope === "topic" || job.scope === "all-topics")
        await runTopicAiMigration(job, storedTopicAiTargets(job), runtime, dependencies)
      else
        await runQuizAiMigration(job, quizAiTarget(job), runtime, dependencies)
      if (!runtime.cancelled) job.status = job.failed > 0 ? "failed" : "completed"
    } catch (cause) {
      if (!runtime.cancelled) {
        const message = cause instanceof Error ? cause.message : String(cause)
        const resumeAt = liveUsageLimitResumeAt(message)
        const activeTask = storedAiQuestionTasks(job).find(task => task.status === "running")
        if (resumeAt !== undefined) {
          // A usage limit with a known reset pauses the job: the quiz in progress and the rest stay to do.
          resetInterruptedJobTasks(storedAiQuestionTasks(job))
          this.waitForUsageLimit(job, resumeAt, message)
        } else {
          if (activeTask) finishJobTask(activeTask, "failed", [message])
          job.status = "failed"; job.errors.push({ questionNo: job.currentQuestion ?? "—", message })
        }
      }
    } finally {
      const activeTask = storedAiQuestionTasks(job).find(task => task.status === "running")
      if (runtime.cancelled && activeTask) finishJobTask(activeTask, "cancelled")
      if (["completed", "failed", "cancelled"].includes(job.status)) finishPendingJobTasks(storedAiQuestionTasks(job), "skipped")
      job.currentQuestion = undefined
      if ((job.status as string) !== "paused") job.finishedAt ??= new Date().toISOString()
      this.runtimes.delete(job.id); await this.persistJob(job); this.schedule()
    }
  }

  private waitForUsageLimit(job: AiMigrationJob, resumeAt: number, message: string) {
    job.status = "paused"
    job.autoResumeAt = new Date(resumeAt).toISOString()
    job.autoResumeReason = message
    job.finishedAt = undefined
    this.autoResumeTimers.set(job.id, resumeAt)
  }

  private clearAutoResume(job: AiMigrationJob) {
    this.autoResumeTimers.clear(job.id)
    job.autoResumeAt = undefined
    job.autoResumeReason = undefined
  }

  /** Resumes a job paused by a usage limit once the limit has reset. */
  private async autoResume(id: string) {
    await this.ensureLoaded()
    const job = this.jobs.find(item => item.id === id)
    if (!job || job.status !== "paused" || !job.autoResumeAt) return
    if (Date.parse(job.autoResumeAt) > Date.now() + 1000) { this.autoResumeTimers.set(job.id, job.autoResumeAt); return }
    await this.resume(id)
  }

  /**
   * A job that failed on a usage limit shortly before Tools started (before it could pause itself) waits for the
   * reset too: the quiz that hit the limit and the quizzes it never reached go back to pending.
   */
  private adoptUsageLimitFailure(job: AiMigrationJob) {
    if (job.status !== "failed" || job.autoResumeAt || !job.finishedAt) return
    const failedAt = Date.parse(job.finishedAt)
    if (!(Date.now() - failedAt < autoResumeAdoptWindowMs)) return
    const last = job.errors.at(-1)
    const resumeAt = usageLimitResumeAt(last?.message, failedAt)
    if (!last || resumeAt === undefined) return
    const tasks = storedAiQuestionTasks(job)
    for (const task of tasks) {
      const hitLimit = task.status === "failed" && task.details?.length === 1 && task.details[0] === last.message
      const neverStarted = task.status === "skipped" && !task.startedAt
      if (!hitLimit && !neverStarted) continue
      task.status = "pending"; task.details = []
      delete task.startedAt; delete task.finishedAt; delete task.durationMs
    }
    job.errors.pop()
    this.waitForUsageLimit(job, Math.max(resumeAt, Date.now() + 60_000), last.message)
  }
}
