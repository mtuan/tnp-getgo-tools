import { pdfArtworkDisplaySize, scannedPageWidths } from "../../topics/domain/pdf-display-geometry.js";
import { sharedContextImageReferences, withAiSharedContext } from "./question-shared-context.js";
import { fixStaticQuestionImages } from "./fix-static-question-images.js";
import { questionHasDynamicParams } from "../../quiz-editor/domain/question-dynamics.js";
import { spotCheckDynamicVariants } from "./dynamic-variant-spot-check.js";
import { normalizeOtherChoiceAnswer } from "../../quiz-editor/domain/question-other-choice.js";
import { reviewedQuestionReferences } from "./reviewed-question-references.js";
import { completeAiImageDimensions, completeAiSiblingChoiceDimensions, questionImageFilenames } from "../domain/ai-image-dimensions.js";
import { RejectedProposalError } from "../domain/rejected-proposal.js";
import type { RejectedHandOff } from "./rejected-hand-off.js";
import { setStaticAnswer } from "../domain/set-static-answer.js";
import { validateDynamicProposalSource } from "../domain/dynamic-proposal-source-validation.js";
import { contextConversationCommands, findConversationCommand, findDynamicConversationCommand, removeWatermarkCommand, staticLatexCommand, staticRevisionInstruction, useTableCommand } from "../domain/conversation-commands.js";
import { requestsLatex } from "../domain/latex-question-text.js";
import { isContextQuestion } from "../../topics/domain/shared-context.js";
import { createHash, randomUUID } from "node:crypto";
import { AutoResumeTimers, autoResumeAdoptWindowMs, liveUsageLimitResumeAt, usageLimitResumeAt } from "./usage-limit-auto-resume.js";
import { promises as fs } from "node:fs";
import path from "node:path";
import type {
  ContestQuizQuestionRecord,
  StaticQuestionAnswerResult,
  DynamicQuestionAiJob,
  DynamicQuestionAiJobInput,
  DynamicQuestionAiJobsSnapshot,
  DynamicQuestionFixResult,
  DynamicQuestionProposalResult,
} from "../../../shared/domain/models.js";
import { applyAiAnswer } from "../../quiz-editor/domain/apply-ai-answer.js";
import { applyStaticQuestionChanges, validateStaticQuestionChanges } from "../../quiz-editor/domain/apply-static-question-changes.js";
import type { LocalAiConfiguration } from "./local-ai.js";
import { createJobAiRuntime } from "./ai-job-cli-providers.js";
import { isAiCliProviderPreference } from "../../../shared/domain/ai-cli-provider.js";
import { fillsOptionText, saveAppliedImages, saveReextractedImages, withAppliedImages, type ReextractedImagesOutcome } from "./reextracted-images.js";
import { removeQuestionWatermark } from "./remove-watermark.js";
import { reextractQuizArtwork } from "./reextract-quiz-artwork.js";
import { reimportSavedPdfQuiz } from "./pdf-quiz-full-reimport.js";
import { generateV3DynamicQuestions, validateV3DynamicQuestions } from "./content-v3-dynamic.js";
import { reimportPdfQuiz } from "./pdf-quiz-reimport.js";
import type { DynamicPreviewValidator } from "./dynamic-preview-validation.js";
import { hydrateV3MigrationTopicTitles, hydrateV3QuizJobRoutes, migrateContentV3 } from "./content-v3-migration.js";
import { finishPendingJobTasks } from "../../jobs/main/job-task-tracker.js";
import { pdfImportSteps, trackPdfImport } from "./pdf-import-progress.js";
import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js";
import { inlineImageAssetReferences } from "../../../shared/domain/inline-image-asset.js";
import { v2StaticQuestionEditRoute } from "../../v2/domain/v2-static-question-route.js";
import { contentTopicsRoot, groupedContentV3TopicId, withContentDataset, withGroupedContentV3 } from "../../topics/repository/content-source.js";
import { contentTopicDirectory, markContentV2QuizDeprecated } from "../../topics/repository/content-v2-repository.js";
import { resolveQuizSourcePdfPath } from "../../topics/main/pdf-source-extraction.js";
import { parsePdfQuizCreateInput } from "../domain/pdf-quiz-create-input.js";
import { createV3QuizFromPdf } from "./pdf-quiz-create.js";
import { importArchiveToV3, unresolvedArchiveStaticQuestions } from "../../source-pdf-sync/main/archive-v3-import.js";
import { readSourceAssetRegistry } from "../../topics/main/source-asset-registry.js";
import type { CompetitionQuestionV2 } from "../../topics/domain/content-v2.js";
import { contentQuizManifestPath } from "../../topics/repository/content-v2-repository.js";
import { contentValuesEqual } from "../../quiz-editor/domain/question-comparison.js";
import { questionRecord, quizQuestions } from "./answer-verification-jobs.js";
import { isAiServiceUnavailableError } from "./ai-service-availability.js";
type ConversationCommandMatch = ReturnType<typeof findConversationCommand>;

/** How a Static conversation may create and register source artwork. */
const conversationAssetWorkflow = "Follow the latest request as a conversation. Answer questions directly in aiResponse; only propose changes when requested. You may inspect the PDF and extraction manifest and create needed image assets in this quiz's assets/ and source-extract/ directories. Render actual PDF artwork using the extraction scripts; do not invent images or placeholders. When asked to add letters, numbers or labels to a figure, draw them on a copy of the original image and change nothing else: measure each shape (for example each circle), center its label inside it, and use plain black text sized to fit. Put a label outside its shape, or use another color, only when the administrator asks for that or the inside is already occupied. Then open the saved image and check that every label is inside the right shape before returning it. Register derived assets in source-extract/derived-assets.json with source IDs, page, pixel dimensions, PDF display dimensions at 96/72 scale, and SHA-256. Return real Markdown ![label](asset:filename.png) in mixed text choices. Preserve question JSON files; return changes through the result schema. Do not ask the user to extract assets for you. Preserve existing fields when answering a conversational question.";

async function readSourceDisplayDimensions(manifestPath: string) {
  const directory = path.join(path.dirname(manifestPath), "source-extract");
  const document = await fs.readFile(path.join(directory, "document.json"), "utf8").then(JSON.parse).catch(() => null);
  const registry = await readSourceAssetRegistry(directory).catch(() => []);
  const dimensions = new Map<string, number[]>();
  const pages = document?.pages ?? [];
  const scanWidths = scannedPageWidths(pages);
  for (const page of pages) for (const element of page.elements ?? []) {
    if (element.type !== "image" || !element.asset) continue;
    const size = pdfArtworkDisplaySize(element.bbox, scanWidths.get(page.number));
    if (size) dimensions.set(path.basename(element.asset), [size.width, size.height]);
  }
  for (const element of registry) if (!dimensions.has(path.basename(element.asset)))
    dimensions.set(path.basename(element.asset), [element.displayWidth, element.displayHeight]);
  return dimensions;
}

type StoredState = { jobs: DynamicQuestionAiJob[] };

function validationDynamicSource(
  input: DynamicQuestionAiJobInput,
  result: DynamicQuestionFixResult | DynamicQuestionProposalResult,
) {
  if (["generate", "regenerate"].includes(input.operation))
    return (result as DynamicQuestionProposalResult).proposal;
  if (input.operation !== "fix" || !input.question.advancedDynamic) return undefined;
  const changes = (result as DynamicQuestionFixResult).changes;
  if (!changes.length) return undefined;
  return {
    ...input.question.advancedDynamic,
    ...Object.fromEntries(changes.map(change => [change.field, change.source])),
  };
}

const dynamicSourceFields = ["paramsGeneratorTs", "questionGeneratorTs", "explanationGeneratorTs", "originParamsTs"] as const;

export class DynamicQuestionAiJobManager {
  private jobs: DynamicQuestionAiJob[] = [];
  private loadPromise: Promise<void> | null = null;
  private persistChain = Promise.resolve();
  private pdfStartChain = Promise.resolve();
  private runtimes = new Map<string, () => void>();
  private readonly autoResumeTimers = new AutoResumeTimers(id => this.autoResume(id));

  constructor(
    private readonly userDataPath: string,
    private readonly configuration: LocalAiConfiguration,
    private readonly repositoryRoot?: () => Promise<string>,
    private readonly validatePreview?: DynamicPreviewValidator,
  ) {}

  private get filePath() {
    return path.join(this.userDataPath, "dynamic-question-ai-jobs.json");
  }

  private ensureLoaded() {
    this.loadPromise ??= this.load();
    return this.loadPromise;
  }

  private async load() {
    try {
      const stored = JSON.parse(await fs.readFile(this.filePath, "utf8")) as StoredState;
      this.jobs = Array.isArray(stored.jobs) ? stored.jobs.map((job) =>
        ["queued", "running"].includes(job.status)
          ? { ...job, status: "queued" as const, startedAt: undefined, finishedAt: undefined }
          : job
      ) : [];
    } catch {
      this.jobs = [];
    }
    for (const job of this.jobs) {
      this.adoptUsageLimitFailure(job);
      if (job.status === "paused" && job.autoResumeAt) this.autoResumeTimers.set(job.id, job.autoResumeAt);
    }
    if (this.repositoryRoot && this.jobs.length) {
      const root = await this.repositoryRoot().catch(() => undefined);
      if (root) {
        await hydrateV3MigrationTopicTitles(root, this.jobs);
        await hydrateV3QuizJobRoutes(root, this.jobs).catch(error =>
          console.error("Could not resolve renamed V3 quiz job routes", error));
      }
    }
    await Promise.all(this.jobs.map(async job => {
      if (job.status !== "completed" || job.draftStatus !== "pending" || !job.result || !job.input.manifestPath
        || (job.result as StaticQuestionAnswerResult).answerOnly || (job.result as StaticQuestionAnswerResult).tableRevision
        || (job.result as StaticQuestionAnswerResult).latexRevision
        || !job.input.context.conversationMode || !findConversationCommand(job.input.instructions)) return;
      const dimensions = await readSourceDisplayDimensions(job.input.manifestPath);
      job.result = completeAiImageDimensions(job.result, dimensions, questionImageFilenames(job.input.question as ContestQuizQuestionRecord));
    })).catch(error => console.error("Could not refresh pending AI draft image sizes", error));
    await this.persist();
    this.schedule();
  }

  private async persist() {
    const handedOff = (job: DynamicQuestionAiJob) => Boolean(job.input.context.handedOffFrom);
    // Results handed over by quiz-wide jobs are kept apart, so that they never push out the person's own jobs.
    const retained = new Set([...this.jobs.filter(job => !handedOff(job)).slice(0, 50), ...this.jobs.filter(handedOff).slice(0, 200)].map(job => job.id));
    const byId = new Map(this.jobs.map(job => [job.id, job]));
    for (const job of this.jobs) {
      if (job.input.context.dynamicCodeConversation !== true
        || !(job.draftStatus === "pending" || ["queued", "running", "paused"].includes(job.status))) continue;
      let current: DynamicQuestionAiJob | undefined = job;
      const visited = new Set<string>();
      while (current && !visited.has(current.id)) {
        retained.add(current.id);
        visited.add(current.id);
        const previous: unknown = current.input.context.previousDynamicDraftJobId;
        current = typeof previous === "string" ? byId.get(previous) : undefined;
      }
    }
    const contents = JSON.stringify({ jobs: this.jobs.filter(job => retained.has(job.id)) }, null, 2);
    this.persistChain = this.persistChain.then(async () => {
      await fs.mkdir(this.userDataPath, { recursive: true });
      await fs.writeFile(this.filePath, contents, "utf8");
    });
    await this.persistChain;
  }

  private snapshot(): DynamicQuestionAiJobsSnapshot {
    return { jobs: structuredClone(this.jobs) };
  }

  async list() {
    await this.ensureLoaded();
    return this.snapshot();
  }

  async get(id: string) {
    await this.ensureLoaded();
    const job = this.jobs.find((item) => item.id === id);
    return job ? structuredClone(job) : null;
  }

  async resolveDraft(id: string, resolution: "saved" | "discarded") {
    await this.ensureLoaded();
    const job = this.jobs.find((item) => item.id === id);
    if (!job) return null;
    job.draftStatus = resolution;
    const resolved = structuredClone(job);
    const related = this.jobs.filter(item => item.input.route === job.input.route
      && item.input.manifestPath === job.input.manifestPath);
    if (resolution === "discarded" && job.input.context.dynamicCodeConversation === true) {
      const previous = related.find(item => item.id === job.input.context.previousDynamicDraftJobId
        && item.status === "completed" && item.draftStatus === "superseded");
      if (previous) previous.draftStatus = "pending";
      await this.persist();
      return resolved;
    }
    for (const item of related) {
      if (["running", "queued", "paused"].includes(item.status)) {
        item.status = "cancelled";
        item.finishedAt = new Date().toISOString();
        this.runtimes.get(item.id)?.();
      }
      if (item.draftStatus === "pending") item.draftStatus = "superseded";
    }
    if (resolution === "discarded")
      this.jobs = this.jobs.filter(item => item.draftStatus === "saved" || !related.includes(item));
    await this.persist();
    return resolved;
  }

  /**
   * Keeps a result that a quiz-wide job's check refused in the question's own AI conversation, where a person can compare
   * and apply it. It replaces the last one for the same question; without a result, that one is removed.
   */
  async handOffRejected({ jobId, route, manifestPath, question, context, instructions, operation, outcome }: RejectedHandOff): Promise<string | undefined> {
    await this.ensureLoaded();
    const others = this.jobs.filter(job => job.input.route !== route || !job.input.context.handedOffFrom);
    if (!outcome && others.length === this.jobs.length) return;
    this.jobs = others;
    // Never next to a draft the person has open.
    const busy = this.jobs.some(job => job.input.route === route
      && (job.draftStatus === "pending" || ["queued", "running", "paused"].includes(job.status)));
    const id = outcome && !busy ? randomUUID() : undefined;
    if (outcome && id) {
      const now = new Date().toISOString();
      this.jobs.unshift({ id, operation, status: "completed", createdAt: now, finishedAt: now, ...structuredClone(outcome),
        input: { operation, question: structuredClone(question), context: { ...context, handedOffFrom: jobId }, instructions, route, manifestPath } });
    }
    await this.persist();
    return id;
  }

  async start(input: DynamicQuestionAiJobInput) {
    this.conversationCommand(input);
    if (input.operation === "pdf-create") {
      parsePdfQuizCreateInput(input.context);
      return this.enqueue(input);
    }
    if (input.operation !== "pdf-reimport" || input.route.startsWith("/v2/topics/content-v3/")) return this.enqueue(input);
    const start = this.pdfStartChain.then(async () => {
      const match = /^\/v2\/topics\/content\/([a-z0-9_-]+)\/quizzes\/([a-z0-9_-]+)$/.exec(input.route);
      if (!match || !this.repositoryRoot) throw new Error("The original quiz route is required.");
      const [, topicId, quizId] = match;
      const root = await this.repositoryRoot();
      const manifest = path.join(contentTopicsRoot(root), topicId, "quizzes", quizId, "quiz.json");
      if (input.manifestPath !== manifest) throw new Error("The original quiz path does not match its route.");
      await resolveQuizSourcePdfPath(root, manifest);
      await this.ensureLoaded();
      await markContentV2QuizDeprecated(root, topicId, quizId);
      return this.enqueue(input);
    });
    this.pdfStartChain = start.then(() => undefined, () => undefined);
    return start;
  }

  private conversationCommand(input: DynamicQuestionAiJobInput) {
    const command = input.context.conversationMode ? findConversationCommand(input.instructions) : undefined;
    if ((input.operation === "answer" || input.operation === "revise-static")
      && isContextQuestion(input.question as ContestQuizQuestionRecord)) {
      if (input.operation !== "answer" || !command || !contextConversationCommands.includes(command))
        throw new Error("Use a context formatting or image command, such as /use-table or /combine-question-image.");
    }
    return command;
  }

  private async enqueue(input: DynamicQuestionAiJobInput) {
    if (input.operation === "content-v3-migration" && (input.context.topicIds !== undefined || input.route.endsWith("?scope=filtered"))) {
      const ids = input.context.topicIds;
      if (input.route !== "/v2/topics/content?scope=filtered" || !Array.isArray(ids) || !ids.length
        || !ids.every(id => typeof id === "string" && /^[a-z][a-z0-9_-]*$/.test(id)))
        throw new Error("Select at least one valid topic for v3 migration.");
      input = { ...input, context: { ...input.context, topicIds: [...new Set(ids)].sort() } };
    }
    await this.ensureLoaded();
    const active = this.jobs.find((job) =>
      ["queued", "running", "paused"].includes(job.status)
      && job.input.route === input.route
      && (input.operation !== "pdf-reimport" || job.operation === input.operation)
      && (input.operation !== "pdf-reextract-images" || (job.operation === input.operation
        && (job.input.context.artworkMode === "remap") === (input.context.artworkMode === "remap")))
      && (input.operation !== "content-v3-migration" || (job.operation === input.operation
        && job.input.migrationTaskId === input.migrationTaskId
        && JSON.stringify(job.input.context.topicIds) === JSON.stringify(input.context.topicIds)))
    );
    if (active) return structuredClone(active);
    const job: DynamicQuestionAiJob = {
      id: randomUUID(),
      operation: input.operation,
      input: structuredClone(input),
      status: "queued",
      ...(["pdf-create", "pdf-reimport"].includes(input.operation) ? { steps: pdfImportSteps(input.operation === "pdf-reimport") } : {}),
      createdAt: new Date().toISOString(),
    };
    this.jobs.unshift(job);
    await this.persist();
    this.schedule();
    return structuredClone(job);
  }

  async cancel(id: string) {
    await this.ensureLoaded();
    const job = this.jobs.find((item) => item.id === id);
    if (!job || !["queued", "running", "paused"].includes(job.status)) return this.snapshot();
    this.clearAutoResume(job);
    this.runtimes.get(id)?.();
    job.status = "cancelled";
    job.finishedAt = new Date().toISOString();
    await this.persist();
    return this.snapshot();
  }

  /** Only the archive V3 import pauses: it stops the current paper and keeps finished ones for resume. */
  async pause(id: string) {
    await this.ensureLoaded();
    const job = this.jobs.find((item) => item.id === id);
    if (job?.operation === "archive-v3-import" && ["queued", "running"].includes(job.status)) {
      job.status = "paused";
      (job.logs ??= []).push({ timestamp: new Date().toISOString(), stream: "system", message: "Paused. Finished papers are kept." });
      this.runtimes.get(id)?.();
      await this.persist();
    }
    return this.list();
  }
  async resume(id: string) {
    await this.ensureLoaded();
    const job = this.jobs.find((item) => item.id === id);
    if (job?.status === "paused" && job.autoResumeAt) {
      this.clearAutoResume(job);
      (job.logs ??= []).push({ timestamp: new Date().toISOString(), stream: "system", message: "Resuming after the AI usage limit." });
      // Other AI jobs pick up again like a retry, from their saved checkpoints.
      if (job.operation !== "archive-v3-import") { job.status = "failed"; return this.retry(id); }
    }
    if (job?.operation === "archive-v3-import" && job.status === "paused") {
      job.status = "queued";
      job.finishedAt = undefined;
      (job.logs ??= []).push({ timestamp: new Date().toISOString(), stream: "system", message: "Resumed." });
      await this.persist();
      this.schedule();
    }
    return this.list();
  }

  async retry(id: string) {
    await this.ensureLoaded();
    const job = this.jobs.find((item) => item.id === id);
    if (job && ["failed", "cancelled"].includes(job.status)) {
      if (job.input.operation === "answer" && job.input.fixImages && job.input.manifestPath && this.repositoryRoot
        && job.input.route.startsWith("/v2/topics/content/")) {
        const manifest = path.relative(await this.repositoryRoot(), job.input.manifestPath);
        if (manifest.split(path.sep)[0] === "content-v3")
          job.input = { ...job.input, route: job.input.route.replace("/v2/topics/content/", "/v2/topics/content-v3/") };
      }
      job.status = "queued";
      job.startedAt = undefined;
      job.finishedAt = undefined;
      job.error = undefined;
      job.result = undefined;
      job.rejected = undefined;
      job.rejectedStaticChanges = undefined;
      job.previewConflicts = undefined;
      job.resultRoute = undefined;
      job.draftStatus = undefined;
      job.autoSaved = undefined;
      job.draftReason = undefined;
      (job.logs ??= []).push({ timestamp: new Date().toISOString(), stream: "system", message: "Retry queued." });
      await this.persist();
      this.schedule();
    }
    return this.snapshot();
  }

  async retryMigrationTask(id: string, taskId: string) {
    await this.ensureLoaded();
    const job = this.jobs.find(item => item.id === id);
    const task = job?.steps?.find(step => step.id === taskId);
    if (!job || job.operation !== "content-v3-migration" || job.status !== "running" || !task)
      throw new Error("The migration job is no longer running or the task could not be found.");
    if (task.status !== "failed" || !task.finishedAt)
      throw new Error("Only a task that has stopped with an error can be retried.");
    task.status = "pending";
    task.startedAt = undefined;
    task.finishedAt = undefined;
    task.durationMs = undefined;
    task.completed = 0;
    task.details = [];
    (job.logs ??= []).push({ timestamp: new Date().toISOString(), stream: "system", message: `${taskId}: Retry queued.` });
    await this.persist();
  }

  async delete(id: string) {
    await this.ensureLoaded();
    const job = this.jobs.find((item) => item.id === id);
    if (!job || ["queued", "running", "paused"].includes(job.status) || job.draftStatus === "pending") return this.snapshot();
    this.jobs = this.jobs.filter((item) => item.id !== id);
    await this.persist();
    return this.snapshot();
  }

  async clearFinished() {
    await this.ensureLoaded();
    this.jobs = this.jobs.filter((job) => ["queued", "running", "paused"].includes(job.status));
    await this.persist();
    return this.snapshot();
  }

  private schedule() {
    for (const job of this.jobs.filter(item => item.status === "queued")) {
      if (this.runtimes.size >= 2) return;
      if (job.operation === "content-v3-migration" && this.jobs.some(item =>
        item.operation === "content-v3-migration" && this.runtimes.has(item.id))) continue;
      if (job.operation === "archive-v3-import" && this.jobs.some(item =>
        item.operation === "archive-v3-import" && this.runtimes.has(item.id))) continue;
      if ((job.operation === "pdf-reextract-images" || job.operation === "pdf-reimport")
        && this.jobs.some(item => (item.operation === "pdf-reextract-images" || item.operation === "pdf-reimport")
          && item.input.manifestPath === job.input.manifestPath && this.runtimes.has(item.id))) continue;
      void this.run(job);
    }
  }

  private async run(job: DynamicQuestionAiJob) {
    // An archive import can carry its own provider; every other job follows the global preference.
    const jobProvider = job.operation === "archive-v3-import" && isAiCliProviderPreference(job.input.context.aiProvider) ? job.input.context.aiProvider : null;
    const { service, createCliProvider: createCodex, cancel } = createJobAiRuntime(job,
      jobProvider ? { ...this.configuration, cliProvider: () => jobProvider } : this.configuration, () => this.persist());
    this.runtimes.set(job.id, cancel);
    job.status = "running";
    job.startedAt = new Date().toISOString();
    job.finishedAt = undefined;
    job.error = undefined;
    job.result = undefined;
    job.rejected = undefined;
    job.rejectedStaticChanges = undefined;
    const progress = ["pdf-create", "pdf-reimport"].includes(job.operation) ? trackPdfImport(job, () => this.persist(), job.operation === "pdf-reimport") : undefined;
    await this.persist();
    try {
      // A question that continues a shared context (Q22–24 after a lead-in) gets it in every AI request below.
      const input = await this.withSharedContext(job.input);
      const interactiveContext = input.context.dynamicCodeConversation === true
        ? {
            ...input.context,
            ...(/^\/refer(?:\s|$)/.test(input.instructions.trim())
              && typeof input.context.manifestPath === "string" ? {
                reviewedQuestionReferences: await reviewedQuestionReferences(input.context.manifestPath, input.question),
              } : {}),
            imagePaths: await this.resolveQuestionImages({
              ...input,
              manifestPath: input.manifestPath ?? (typeof input.context.manifestPath === "string" ? input.context.manifestPath : undefined),
            }, true),
          }
        : input.context;
      const command = this.conversationCommand(input);
      const formatTable = input.operation === "answer" && command === useTableCommand;
      const formatLatex = input.operation === "answer" && command === staticLatexCommand;
      const formattingOnly = formatTable || formatLatex;
      if (input.operation === "content-v3-migration") {
        const match = /^\/v2\/topics\/content(?:\/([a-z][a-z0-9_-]*)|\?scope=filtered)?$/.exec(input.route);
        if (!match || !this.repositoryRoot) throw new Error("The source topic route is invalid.");
        const selected = input.context.topicIds as string[] | undefined;
        if (!this.validatePreview) throw new Error("Dynamic question preview validation is unavailable.");
        await migrateContentV3(await this.repositoryRoot(), match[1] ? [match[1]] : selected, job, createCodex, this.validatePreview, () => this.persist());
        if (job.status === "running") job.status = "completed";
        return;
      }
      if (input.operation === "archive-v3-import") {
        if (!this.repositoryRoot || !this.validatePreview) throw new Error("Quiz repository or dynamic validation is unavailable.");
        await importArchiveToV3(await this.repositoryRoot(), job, createCodex, this.validatePreview, () => this.persist());
        if (job.status === "running") job.status = "completed";
        return;
      }
      if (input.operation === "pdf-reextract-images") {
        const match = /^\/v2\/topics\/content-v3\/(.+)\/quizzes\/([a-z][a-z0-9_-]*)$/.exec(input.route);
        if (!match || !input.manifestPath || !this.repositoryRoot) throw new Error("The quiz artwork route is invalid.");
        const skipped = Array.isArray(input.context.skip) ? input.context.skip.filter((id): id is string => typeof id === "string") : [];
        const log = async (message: string) => {
          (job.logs ??= []).push({ timestamp: new Date().toISOString(), stream: "system", message });
          await this.persist();
        };
        if (input.context.artworkMode === "ai") {
          await this.reextractImagesWithAi(job, { ...input, manifestPath: input.manifestPath }, match[1], match[2], new Set(skipped), service, log);
          if (job.status === "running") {
            job.resultRoute = input.route + "?tab=static";
            job.status = "completed";
          }
          return;
        }
        const result = await reextractQuizArtwork(await this.repositoryRoot(), match[1], match[2], input.manifestPath,
          new Set(skipped), () => job.status !== "running", log, input.context.artworkMode === "remap" ? "remap" : "reextract");
        await log(`Updated artwork in ${result.changed} questions. ${result.unresolved.length ? `Review: ${result.unresolved.join(", ")}.` : "All mapped images verified."}`);
        if (job.status === "running") {
          job.resultRoute = input.route + "?tab=static";
          job.status = "completed";
        }
        return;
      }
      if (input.operation === "pdf-create") {
        const match = /^\/v2\/topics\/content-v3\/(.+)\/quizzes\/([a-z][a-z0-9_-]*)$/.exec(input.route);
        if (!match || !this.repositoryRoot) throw new Error("The destination quiz route is invalid.");
        const created = parsePdfQuizCreateInput(input.context);
        if (created.quizId !== match[2]) throw new Error("The destination quiz ID does not match its route.");
        const root = await this.repositoryRoot();
        const result = await withGroupedContentV3(root, async () => {
          const topicId = groupedContentV3TopicId(match[1]);
          if (!topicId) throw new Error("The destination topic could not be found.");
          return createV3QuizFromPdf(
            root, topicId, created, job.id, createCodex(),
            () => job.status !== "running", progress!,
          );
        });
        job.resultRoute = result.route;
        job.status = "completed";
        return;
      }
      if (input.operation === "pdf-reimport") {
        if (!input.manifestPath || !this.repositoryRoot) throw new Error("Quiz repository is unavailable.");
        const inputRoute = /^\/v2\/topics\/content-v3\/(.+)\/quizzes\/([a-z][a-z0-9_-]*)$/.exec(input.route);
        if (inputRoute) {
          const root = await this.repositoryRoot();
          const [, topicLocator, quizId] = inputRoute;
          const manifest = input.manifestPath;
          const cancelled = () => job.status !== "running";
          const skip = new Set(Array.isArray(input.context.skip)
            ? input.context.skip.filter((id): id is string => typeof id === "string") : []);
          // A real reimport: extract, transcribe, solve and translate again from the quiz's own PDF.
          void manifest;
          const validatePreview = this.validatePreview;
          const result = await withGroupedContentV3(root, async () => {
            const topicId = groupedContentV3TopicId(topicLocator);
            if (!topicId) throw new Error("The quiz topic could not be found.");
            const saved = await reimportSavedPdfQuiz(root, topicId, quizId, job.id, createCodex(), cancelled, progress!, skip);
            // A quiz split into one quiz per exam no longer exists here: run Dynamic on each new quiz instead.
            if (cancelled() || !validatePreview || "split" in saved) finishPendingJobTasks(job.steps ?? [], "skipped");
            if (cancelled() || !validatePreview || "split" in saved) return saved;
            const blocked = await unresolvedArchiveStaticQuestions(saved.directory);
            await progress!.start("dynamic");
            await progress!.update("Generating Dynamic versions that reproduce Static exactly.");
            // Generation is the first half of the Dynamic task and validation the second, counted per question.
            await generateV3DynamicQuestions(saved.directory, createCodex(), cancelled,
              (message, completed, total) => progress!.update(message, completed, total ? total * 2 : undefined),
              message => progress!.activity(`Dynamic generation · ${message}`), blocked);
            if (cancelled()) return saved;
            const failures = await validateV3DynamicQuestions(saved.directory, createCodex(), validatePreview, cancelled,
              (message, completed, total) => progress!.update(message, total + completed, total * 2), blocked);
            await progress!.done(failures ? `${failures} questions still need review before their Dynamic versions are ready.` : "All Dynamic versions match Static.");
            return saved;
          });
          if (!cancelled()) {
            job.resultRoute = result.route;
            job.status = "completed";
          }
          return;
        }
        const result = await reimportPdfQuiz(await this.repositoryRoot(), input.manifestPath, job.id, createCodex(), () => job.status !== "running", progress!);
        job.resultRoute = result.route;
        job.status = "completed";
        return;
      }
      const localAnswer = input.operation === "answer" && command?.name === "/set-answer"
        ? setStaticAnswer(input)
        : input.operation === "answer" && command === removeWatermarkCommand && this.repositoryRoot
          ? await removeQuestionWatermark(await this.repositoryRoot(), input) : undefined;
      let imageResult: StaticQuestionAnswerResult | undefined;
      if (!localAnswer && input.operation === "answer" && input.fixImages && !command?.imageAction && !formattingOnly) {
        if (!this.repositoryRoot) throw new Error("Quiz repository is unavailable.");
        imageResult = await fixStaticQuestionImages(await this.repositoryRoot(), input, createCodex(), () => job.status !== "running", message => {
          (job.logs ??= []).push({ timestamp: new Date().toISOString(), stream: "system", message });
          void this.persist().catch(cause => console.error("Could not save image repair progress", cause));
        });
      }
      const answerInput = imageResult
        ? { ...input, question: applyAiAnswer(input.question as ContestQuizQuestionRecord, imageResult) }
        : input;
      job.result = localAnswer ?? (imageResult && input.solveQuestion === false && input.updateText !== true ? imageResult
        : input.operation === "answer" || input.operation === "revise-static"
        ? await service.answerStaticQuestion({
            question: answerInput.question,
            formatTable,
            formatLatex,
            imageAction: command?.imageAction,
            context: await this.answerContext(input, command),
            // A LaTeX conversion reads the pictures it may replace; one with a missing file is simply kept.
            imagePaths: formatTable ? [] : await this.resolveQuestionImages(answerInput, formatLatex || Boolean(command?.imageAction),
              formatLatex || Boolean(command?.questionDataOnly) || requestsLatex(input.instructions)),
            comment: input.operation === "answer" ? input.instructions : undefined,
            revisionInstruction: input.operation === "revise-static"
              ? input.regenerateStatic
                ? ["Regenerate the bilingual solution from the supplied question and images, and fix the format of the question text. Correct any errors.", input.instructions].filter(Boolean).join("\n\n")
                : input.instructions
              : input.updateText === true
                ? staticRevisionInstruction(input.instructions)
                : undefined,
          })
        : input.operation === "fix"
        ? await service.fixDynamicQuestion({
            originalQuestion: input.question,
            currentCode: input.question.advancedDynamic!,
            currentSummary: input.currentSummary!,
            context: interactiveContext,
            diagnostics: input.diagnostics,
            instructions: input.instructions,
            provider: "cli",
          })
        : await service.createDynamicQuestionProposal({
            question: input.question,
            context: interactiveContext,
            instructions: input.instructions || undefined,
            provider: "cli",
          }));
      const { rejected, ...accepted } = job.result as StaticQuestionAnswerResult;
      if (rejected) {
        job.result = accepted;
        await this.keepRejected(job, rejected, imageResult);
      }
      const { rejectedStaticChanges, ...acceptedFix } = job.result as DynamicQuestionFixResult;
      if (rejectedStaticChanges) {
        job.result = acceptedFix;
        job.rejectedStaticChanges = rejectedStaticChanges;
      }
      if (["generate", "regenerate"].includes(input.operation) && job.result) {
        const diagnostics = validateDynamicProposalSource((job.result as DynamicQuestionProposalResult).proposal);
        if (diagnostics.length) {
          (job.logs ??= []).push({
            timestamp: new Date().toISOString(),
            stream: "system",
            message: `Generated source failed deterministic validation. Retrying once: ${diagnostics.join(" ")}`,
          });
          await this.persist();
          job.result = await service.createDynamicQuestionProposal({
            question: input.question,
            context: interactiveContext,
            instructions: [
              input.instructions,
              "The previous proposal failed deterministic source validation. Correct every diagnostic below and return a complete replacement proposal.",
              ...diagnostics,
            ].filter(Boolean).join("\n\n"),
            provider: "cli",
          });
          const retryDiagnostics = validateDynamicProposalSource((job.result as DynamicQuestionProposalResult).proposal);
          // Still kept as a draft with the problems listed, so "Apply anyway" can take it.
          if (retryDiagnostics.length)
            job.previewConflicts = ["The proposal failed source validation after one repair attempt:", ...retryDiagnostics];
        }
      }
      const explanationOnly = input.operation === "fix" && findDynamicConversationCommand(input.instructions)?.name === "/update-explanation";
      if (explanationOnly && job.result) {
        const result = job.result as DynamicQuestionFixResult;
        if (result.staticQuestionChanges?.length || result.changes.some(({ field }) => field !== "explanationGeneratorTs"))
          throw new Error("/update-explanation may only change explanationGeneratorTs.");
      }
      const candidateDynamic = job.result
        ? validationDynamicSource(input, job.result as DynamicQuestionFixResult | DynamicQuestionProposalResult)
        : undefined;
      if (input.operation === "fix" && candidateDynamic) {
        // Only the fields this fix changed are judged: a problem already in untouched code is not the fix's fault
        // and must not block it (e.g. /update-explanation on a question whose question code has an old style issue).
        const changedFields = new Set((job.result as DynamicQuestionFixResult).changes.map(({ field }) => field as string));
        const diagnostics = validateDynamicProposalSource(candidateDynamic)
          .filter(message => ![...dynamicSourceFields].some(field => message.startsWith(`${field}:`) && !changedFields.has(field)));
        if (diagnostics.length)
          job.previewConflicts = ["The proposal failed source validation:", ...diagnostics];
      }
      if (imageResult?.imageRevision && (input.solveQuestion !== false || input.updateText === true))
        job.result = { ...job.result as StaticQuestionAnswerResult, imageRevision: { ...imageResult.imageRevision, imageOnly: false } };
      if (!localAnswer && !formattingOnly && input.manifestPath && job.result)
        job.result = await this.completeAnswerAssets(input, input.manifestPath, job.result, command);
      const staticQuestionChanges = (job.result as DynamicQuestionFixResult).staticQuestionChanges;
      if (staticQuestionChanges?.length) {
        validateStaticQuestionChanges(input.question as ContestQuizQuestionRecord, staticQuestionChanges);
      }
      if (input.operation === "revise-static" || input.operation === "answer") {
        applyAiAnswer(input.question as ContestQuizQuestionRecord, job.result as StaticQuestionAnswerResult);
      }
      if (candidateDynamic) {
        if (!this.validatePreview)
          throw new Error("Dynamic question preview validation is unavailable.");
        const previewQuestion = applyStaticQuestionChanges(
          input.question as ContestQuizQuestionRecord,
          staticQuestionChanges,
        );
        const validation = await this.validatePreview({
          record: {
            ...previewQuestion,
            answer: normalizeOtherChoiceAnswer(previewQuestion.answer),
            authoringMode: "advanced-dynamic",
            advancedDynamic: candidateDynamic,
          } as ContestQuizQuestionRecord,
          matchStaticExplanation: explanationOnly,
          quizSharedCode: typeof input.context.quizSharedCode === "string"
            ? input.context.quizSharedCode
            : "",
        });
        // A proposal that fails a check is still kept as a draft: the reply lists the problems and the Dynamic tab
        // offers "Apply anyway", so a person can take it and finish it by hand.
        if (validation.status === "error")
          job.previewConflicts = [...(job.previewConflicts ?? []), `The proposal failed validation:`, ...validation.diagnostics];
        // /generate and /match-static must also reproduce the Static explanations exactly at the original parameters.
        const templateCommand = ["/generate", "/match-static"].includes(findDynamicConversationCommand(input.instructions)?.name ?? "");
        const staticExplanation = (previewQuestion.explanation ?? {}) as { en?: unknown };
        if (validation.status === "passed" && templateCommand && !explanationOnly
          && typeof staticExplanation.en === "string" && staticExplanation.en.trim()) {
          const explanationCheck = await this.validatePreview({
            record: { ...previewQuestion, answer: normalizeOtherChoiceAnswer(previewQuestion.answer),
              authoringMode: "advanced-dynamic", advancedDynamic: candidateDynamic } as ContestQuizQuestionRecord,
            matchStaticExplanation: true,
            quizSharedCode: typeof input.context.quizSharedCode === "string" ? input.context.quizSharedCode : "",
          });
          if (explanationCheck.status === "error")
            job.previewConflicts = [...(job.previewConflicts ?? []), "The proposal's explanation does not match the Static explanation:", ...explanationCheck.diagnostics];
        }
        // A generator with parameters must also give a solvable question with one correct answer for random draws,
        // which only solving them shows. The AI solves a few; a failure rejects the proposal with the concrete draw.
        if (validation.status === "passed" && !job.previewConflicts?.length && questionHasDynamicParams(candidateDynamic)) {
          (job.logs ??= []).push({ timestamp: new Date().toISOString(), stream: "system", message: "Solving random variants to check the generator." });
          await this.persist();
          const defects = await spotCheckDynamicVariants({
            service, validatePreview: this.validatePreview,
            record: { ...previewQuestion, answer: normalizeOtherChoiceAnswer(previewQuestion.answer),
              authoringMode: "advanced-dynamic", advancedDynamic: candidateDynamic } as ContestQuizQuestionRecord,
            quizSharedCode: typeof input.context.quizSharedCode === "string" ? input.context.quizSharedCode : "",
            imagePaths: await this.resolveQuestionImages(input, false, true),
            context: { contestId: String(input.context.contestId ?? ""), quizId: String(input.context.quizId ?? ""), title: String(input.context.title ?? ""),
              ...(input.context.sharedContext ? { sharedContext: input.context.sharedContext } : {}) },
          });
          if (defects.length)
            job.previewConflicts = [...(job.previewConflicts ?? []), "The proposal makes invalid random variants, so its parameters need fixing:", ...defects];
        }
      }
      // While it saves, the job still runs, so the page never shows a draft of images that are about to be saved.
      const images = job.status === "running" && command?.savesImages && input.operation === "answer"
        ? await this.saveImages(job, input) : undefined;
      if (job.status === "running" || images?.status === "saved") {
        job.status = "completed";
        const conversationalResult = job.result as { changes?: unknown[]; staticQuestionChanges?: unknown[] };
        const answerOnly = input.context.dynamicCodeConversation === true && input.operation === "fix"
          && conversationalResult.changes?.length === 0 && conversationalResult.staticQuestionChanges?.length === 0;
        const tableRevision = (job.result as StaticQuestionAnswerResult).tableRevision;
        const latexRevision = (job.result as StaticQuestionAnswerResult).latexRevision;
        if (answerOnly || (tableRevision && !Object.keys(tableRevision).length) || latexRevision?.length === 0 || images?.status === "unchanged") {
          await this.persist();
          return;
        }
        for (const previous of this.jobs) {
          if (previous.id !== job.id && previous.input.route === job.input.route && previous.draftStatus === "pending")
            previous.draftStatus = "superseded";
        }
        job.draftStatus = "pending";
        if (images?.status === "saved") Object.assign(job, { draftStatus: "saved", autoSaved: true });
        if (images?.status === "draft") job.draftReason = images.reason;
      }
    } catch (cause) {
      if (!["cancelled", "paused"].includes(job.status as string)) {
        job.error = cause instanceof Error ? cause.message : String(cause);
        // Images repaired in the same run are lost with it, so a result that relies on them is not kept.
        if (cause instanceof RejectedProposalError && !(job.input.fixImages && !this.conversationCommand(job.input)))
          await this.keepRejected(job, cause.rejected);
        const resumeAt = liveUsageLimitResumeAt(job.error);
        if (resumeAt !== undefined) this.waitForUsageLimit(job, resumeAt);
        else job.status = "failed";
      }
    } finally {
      if (job.status !== "completed" && ["pdf-create", "pdf-reimport"].includes(job.operation))
        progress?.stop(job.error ? "failed" : "cancelled", job.error ?? "PDF import cancelled.");
      if ((job.status as string) === "paused" && job.autoResumeAt) {
        // An archive import pauses itself when a paper hits the limit; the timer resumes it.
        job.finishedAt = undefined;
        this.autoResumeTimers.set(job.id, job.autoResumeAt);
      } else job.finishedAt ??= new Date().toISOString();
      this.runtimes.delete(job.id);
      await this.persist();
      this.schedule();
    }
  }

  /** Puts extracted images into the saved question. A result that can't be saved stays a draft, with the reason. */
  private async saveImages(job: DynamicQuestionAiJob, input: DynamicQuestionAiJobInput): Promise<ReextractedImagesOutcome> {
    const log = (message: string) => (job.logs ??= []).push({ timestamp: new Date().toISOString(), stream: "system", message });
    try {
      if (!this.repositoryRoot) throw new Error("Quiz repository is unavailable.");
      const outcome = await saveReextractedImages(await this.repositoryRoot(),
        { ...input, question: input.question as ContestQuizQuestionRecord }, job.result as StaticQuestionAnswerResult);
      log(outcome.status === "draft" ? `The new images were kept as a draft (${outcome.reason}).`
        : outcome.status === "saved" ? "The new images were saved into the question." : "The images did not change.");
      return outcome;
    } catch (cause) {
      log(`The new images could not be saved, so they were kept as a draft. ${cause instanceof Error ? cause.message : String(cause)}`);
      return { status: "draft", reason: "save-failed" };
    }
  }

  /**
   * "Re-extract images" from the quiz Fix menu: runs the /re-extract-images conversation command on every Static
   * question in turn, through the same request, asset checks and apply step as the conversation, and saves each
   * changed question as unreviewed. Questions with open edits, linked source questions and failures are skipped.
   */
  private async reextractImagesWithAi(
    job: DynamicQuestionAiJob, input: DynamicQuestionAiJobInput & { manifestPath: string }, topicLocator: string, quizId: string,
    skip: ReadonlySet<string>, service: Awaited<ReturnType<typeof createJobAiRuntime>>["service"], log: (message: string) => Promise<void>,
  ) {
    if (!this.repositoryRoot) throw new Error("Quiz repository is unavailable.");
    const root = await this.repositoryRoot();
    const resolvedTopicId = await withGroupedContentV3(root, async () => {
      const topicId = groupedContentV3TopicId(topicLocator);
      if (!topicId) throw new Error("The quiz topic could not be found.");
      if (contentQuizManifestPath(root, topicId, quizId) !== input.manifestPath) throw new Error("The quiz path does not match its route.");
      return topicId;
    });
    const target = { topicId: resolvedTopicId, quizId, title: String(input.context.title ?? quizId) };
    const questions = (await withGroupedContentV3(root, () => quizQuestions(root, target)))
      .filter((question): question is CompetitionQuestionV2 => question.type === "competition-question" && !question.src);
    const cancelled = () => job.status !== "running";
    const tally = { changed: 0, unchanged: 0, skipped: [] as string[], failed: [] as string[] };
    await log(`Re-extracting images with /re-extract-images for ${questions.length} questions.`);
    for (const [index, before] of questions.entries()) {
      if (cancelled()) return;
      if (skip.has(before.id)) { tally.skipped.push(before.id); continue; }
      await log(`${before.id}: re-extracting images (${index + 1}/${questions.length}).`);
      try {
        const record = questionRecord(before) as ContestQuizQuestionRecord;
        if (isContextQuestion(before as { kind?: unknown })) (record as Record<string, unknown>).kind = (before as { kind?: unknown }).kind;
        if (before.contextRef) (record as Record<string, unknown>).contextRef = before.contextRef;
        const questionInput = await this.withSharedContext({
          ...input, operation: "answer", question: record, instructions: "/re-extract-images",
          context: { ...input.context, conversationMode: true, manifestPath: input.manifestPath, artworkMode: undefined, skip: undefined },
        });
        const command = this.conversationCommand(questionInput);
        if (!command?.imageAction) throw new Error("The /re-extract-images command is unavailable.");
        const answer = await service.answerStaticQuestion({
          question: record,
          imageAction: command.imageAction,
          context: await this.answerContext(questionInput, command),
          imagePaths: await this.resolveQuestionImages(questionInput, true, false),
          comment: questionInput.instructions,
        });
        if (cancelled()) return;
        const completed = await this.completeAnswerAssets(questionInput, input.manifestPath, answer, command) as StaticQuestionAnswerResult;
        // Option text read from the PDF needs a person's check, and a quiz-wide run has no draft to show it in.
        if (fillsOptionText(completed)) {
          tally.skipped.push(before.id);
          await log(`${before.id}: its options are printed as text inside a picture. Run /re-extract-images on the question itself to check that text.`);
          continue;
        }
        const applied = applyAiAnswer(record, completed);
        const proposed = withAppliedImages(before, applied);
        const snapshot = (question: CompetitionQuestionV2) => ({ text: question.text, assets: question.assets, answer: question.answer });
        if (contentValuesEqual(snapshot(before), snapshot(proposed))) { tally.unchanged += 1; continue; }
        const saved = await saveAppliedImages(root, target, before.id, applied, latest => contentValuesEqual(before, latest));
        if (saved) { tally.changed += 1; await log(`${before.id}: images updated.${completed.aiResponse ? ` ${completed.aiResponse}` : ""}`); }
        else { tally.skipped.push(before.id); await log(`${before.id}: edited while its images were re-extracted, so nothing was saved.`); }
      } catch (cause) {
        if (cancelled()) return;
        if (isAiServiceUnavailableError(cause) || liveUsageLimitResumeAt(cause instanceof Error ? cause.message : String(cause)) !== undefined) throw cause;
        tally.failed.push(before.id);
        await log(`${before.id}: failed. ${cause instanceof Error ? cause.message : String(cause)}`);
      }
    }
    await log([`Updated images in ${tally.changed} questions, ${tally.unchanged} unchanged.`,
      tally.skipped.length ? `Skipped: ${tally.skipped.join(", ")}.` : "",
      tally.failed.length ? `Failed: ${tally.failed.join(", ")}.` : ""].filter(Boolean).join(" "));
  }

  /** The context of a Static answer request, including the PDF asset workflow for conversation commands. */
  private async answerContext(input: DynamicQuestionAiJobInput, command: ConversationCommandMatch): Promise<Record<string, unknown>> {
    return { ...input.context, commandInstruction: isContextQuestion(input.question as ContestQuizQuestionRecord) && command?.imageAction
      ? `${command.instruction} The selected record is a shared context passage. Work only on its body artwork. Exclude figures from the questions that follow it and leave the answer choices array empty.`
      : command?.instruction, ...(command?.questionDataOnly ? {
      // Question-only commands run read-only, with no PDF or asset workflow to explore.
      conversationMode: false, questionDataOnly: true,
    } : input.context.conversationMode && input.manifestPath ? {
      quizDirectory: path.dirname(input.manifestPath),
      sourcePdf: await resolveQuizSourcePdfPath(await this.repositoryRoot!(), input.manifestPath).catch(() => undefined),
      assetWorkflow: conversationAssetWorkflow,
    } : {}) };
  }

  /** Fills in image display sizes and checks that every asset the AI referenced exists and matches its registration. */
  /** Keeps a refused result for "Apply anyway", but only when it can be applied: it fits the question and its images exist. */
  private async keepRejected(job: DynamicQuestionAiJob, rejected: NonNullable<DynamicQuestionAiJob["rejected"]>, imageResult?: StaticQuestionAnswerResult) {
    const { input } = job;
    try {
      let result = rejected.result;
      if (imageResult?.imageRevision) result = { ...result, imageRevision: { ...imageResult.imageRevision, imageOnly: false } };
      if (!result.latexRevision && !result.tableRevision && input.manifestPath)
        result = await this.completeAnswerAssets(input, input.manifestPath, result, this.conversationCommand(input));
      applyAiAnswer(structuredClone(input.question) as ContestQuizQuestionRecord, result);
      job.rejected = { ...rejected, result };
    } catch (cause) {
      (job.logs ??= []).push({ timestamp: new Date().toISOString(), stream: "system",
        message: `The refused result can't be applied either: ${cause instanceof Error ? cause.message : String(cause)}` });
    }
  }

  private async completeAnswerAssets<T extends DynamicQuestionAiJob["result"]>(input: DynamicQuestionAiJobInput, manifestPath: string, result: T, command: ConversationCommandMatch): Promise<T> {
    let current = result as NonNullable<DynamicQuestionAiJob["result"]>;
    const dimensions = await readSourceDisplayDimensions(manifestPath);
    current = !command?.imageAction && (input.operation === "answer" || input.operation === "revise-static")
      ? completeAiSiblingChoiceDimensions(current as StaticQuestionAnswerResult, input.question as ContestQuizQuestionRecord, dimensions)
      : completeAiImageDimensions(current, dimensions, command?.imageAction
        ? questionImageFilenames(input.question as ContestQuizQuestionRecord) : undefined);
    const references = [...JSON.stringify(current, (key, value) => key === "aiResponse" ? undefined : value).matchAll(/asset:([^\s"'`?\\)\]}]+)/g)].map(match => match[1]);
    const extraction = path.join(path.dirname(manifestPath), "source-extract");
    const registered = command?.imageAction ? await readSourceAssetRegistry(extraction) : [];
    for (const asset of new Set(references)) {
      if (path.isAbsolute(asset) || asset.split(/[\\/]/).includes(".."))
        throw new Error("AI returned an invalid image asset path.");
      const candidates = [path.join(path.dirname(manifestPath), "assets", asset),
        path.join(path.dirname(path.dirname(path.dirname(manifestPath))), "assets", asset)];
      const exists = await Promise.all(candidates.map(candidate => fs.stat(candidate).then(stat => stat.isFile()).catch(() => false)));
      if (!exists.some(Boolean)) throw new Error(`AI referenced an image asset that does not exist: ${asset}`);
      const entry = registered.find(item => item.asset === "assets/" + asset);
      if (entry) {
        const pickerFile = path.join(extraction, entry.asset);
        if (!await fs.stat(pickerFile).then(stat => stat.isFile(), () => false)) {
          const bytes = await fs.readFile(candidates[exists.indexOf(true)]);
          if (createHash("sha256").update(bytes).digest("hex") !== entry.sha256)
            throw new Error("AI artwork does not match the registered source hash: " + asset);
          await fs.mkdir(path.dirname(pickerFile), { recursive: true });
          await fs.writeFile(pickerFile, bytes, { flag: "wx" }).catch(error => {
            if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
          });
        }
      }
    }
    return current as T;
  }

  private waitForUsageLimit(job: DynamicQuestionAiJob, resumeAt: number) {
    job.status = "paused";
    job.autoResumeAt = new Date(resumeAt).toISOString();
    job.finishedAt = undefined;
    (job.logs ??= []).push({ timestamp: new Date().toISOString(), stream: "system",
      message: `AI usage limit reached. Resumes on its own at ${new Date(resumeAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}.` });
    this.autoResumeTimers.set(job.id, resumeAt);
  }

  private clearAutoResume(job: DynamicQuestionAiJob) {
    this.autoResumeTimers.clear(job.id);
    job.autoResumeAt = undefined;
  }

  /** Resumes a job paused by a usage limit once the limit has reset. */
  private async autoResume(id: string) {
    await this.ensureLoaded();
    const job = this.jobs.find(item => item.id === id);
    if (!job || job.status !== "paused" || !job.autoResumeAt) return;
    if (Date.parse(job.autoResumeAt) > Date.now() + 1000) { this.autoResumeTimers.set(job.id, job.autoResumeAt); return; }
    await this.resume(id);
  }

  /**
   * A job that failed on a usage limit shortly before Tools started waits for the reset too. An archive import
   * counts when one of its papers failed on the limit; it redoes failed papers and keeps finished ones on resume.
   */
  private adoptUsageLimitFailure(job: DynamicQuestionAiJob) {
    if (job.status !== "failed" || job.autoResumeAt || !job.finishedAt) return;
    const failedAt = Date.parse(job.finishedAt);
    if (!(Date.now() - failedAt < autoResumeAdoptWindowMs)) return;
    const reasons = job.operation === "archive-v3-import"
      ? (job.steps ?? []).filter(step => step.status === "failed").map(step => step.details.at(-1))
      : [job.error];
    const resumeAt = reasons.map(reason => usageLimitResumeAt(reason, failedAt)).find(at => at !== undefined);
    if (resumeAt !== undefined) this.waitForUsageLimit(job, Math.max(resumeAt, Date.now() + 60_000));
  }

  /** includeInline attaches images placed inside the wording and mixed text choices too, as answer verification needs every image. */
  /** The job's input with `context.sharedContext` added when its question continues a context question. */
  private async withSharedContext(input: DynamicQuestionAiJobInput): Promise<DynamicQuestionAiJobInput> {
    if (!["generate", "regenerate", "fix", "answer", "revise-static"].includes(input.operation)
      || typeof (input.question as { contextRef?: unknown } | undefined)?.contextRef !== "string") return input;
    return { ...input, context: await withAiSharedContext(input.context, await this.questionQuizDirectory(input), input.question as { contextRef?: unknown; kind?: unknown }) };
  }

  private async questionQuizDirectory(input: DynamicQuestionAiJobInput): Promise<string | undefined> {
    if (input.operation === "revise-static") {
      const route = v2StaticQuestionEditRoute(input.route);
      if (!route || !this.repositoryRoot || !/^[a-z][a-z0-9_-]*$/.test(route.quizId))
        throw new Error("The static question quiz is unavailable.");
      const root = await this.repositoryRoot();
      return withContentDataset(root, route.dataset, async () =>
        path.join(contentTopicDirectory(root, route.topicId), "quizzes", route.quizId));
    }
    const manifest = input.manifestPath ?? (typeof input.context.manifestPath === "string" ? input.context.manifestPath : undefined);
    return manifest ? path.dirname(manifest) : undefined;
  }

  private async resolveQuestionImages(input: DynamicQuestionAiJobInput, repairingArtwork = false, includeInline = repairingArtwork): Promise<string[]> {
    if (!input.manifestPath) return [];
    const references = Array.isArray(input.question.image_datas)
      ? input.question.image_datas.filter((value): value is string => typeof value === "string" && value.startsWith("asset:"))
      : [];
    // The shared context's images are part of the question.
    references.push(...sharedContextImageReferences(input.context.sharedContext));
    if (input.operation === "revise-static" || input.operation === "answer") {
      const answer = input.question.answer as { choices?: Record<string, unknown> } | undefined;
      for (const value of Object.values(answer?.choices ?? {})) {
        if (typeof value === "string" && value.startsWith("asset:")) references.push(value);
        else if (includeInline && typeof value === "string") references.push(...inlineImageAssetReferences(value));
      }
    }
    if (includeInline) for (const wording of [input.question.text_en, input.question.text_vn].flat()) {
      if (typeof wording === "string") references.push(...inlineImageAssetReferences(wording));
    }
    let quizDirectory = path.dirname(input.manifestPath);
    if (input.operation === "revise-static") {
      const route = v2StaticQuestionEditRoute(input.route);
      if (!route || !this.repositoryRoot || !/^[a-z][a-z0-9_-]*$/.test(route.quizId))
        throw new Error("The static question quiz is unavailable.");
      const root = await this.repositoryRoot();
      quizDirectory = await withContentDataset(root, route.dataset, async () =>
        path.join(contentTopicDirectory(root, route.topicId), "quizzes", route.quizId));
      await fs.access(path.join(quizDirectory, "quiz.json"));
    }
    const topicDirectory = path.resolve(quizDirectory, "../..");
    const resolved: string[] = [];
    for (const reference of new Set(references)) {
      const relativePath = imageAssetPath(reference);
      if (!relativePath || path.isAbsolute(relativePath) || relativePath.split(/[\\/]/).includes(".."))
        throw new Error(`Invalid question image reference: ${reference}`);
      const candidates = [
        path.resolve(quizDirectory, "assets", relativePath),
        path.resolve(topicDirectory, "assets", relativePath),
      ];
      const found = await Promise.all(candidates.map(async candidate =>
        fs.access(candidate).then(() => candidate).catch(() => null)));
      const imagePath = found.find((candidate): candidate is string => Boolean(candidate));
      if (imagePath) resolved.push(imagePath);
      else if (!repairingArtwork) throw new Error(`Question image was not found: ${reference}`);
    }
    return [...new Set(resolved)];
  }
}
