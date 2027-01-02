import { shell, type IpcMain } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import type { AiMigrationJobManager } from "../../ai/main/ai-migration-jobs.js";
import type { DynamicQuestionAiJobManager } from "../../ai/main/dynamic-question-ai-jobs.js";
import type { LocalWebRuntimeManager } from "../../deployment/main/local-web-runtime.js";
import type { PublishJobManager } from "./publish-jobs.js";
import type { WebDeploymentJobManager } from "../../deployment/main/web-deployment-jobs.js";
import type { NativeDeploymentJobManager } from "../../deployment/main/native-deployment-jobs.js";
import type { FullReleaseJobManager } from "../../deployment/main/full-release-jobs.js";
import type { BackgroundJob } from "../../../shared/domain/models.js";
import type { AmcImportJobManager } from "../../amc-import/main/amc-import-jobs.js";
import type { SourcePdfSyncJobManager } from "../../source-pdf-sync/main/source-pdf-sync-jobs.js";
import type { ContestScheduleJobManager } from "../../topics/main/contest-schedule-jobs.js";
import type { WebGitJobManager } from "../../deployment/main/web-git-jobs.js";
import type { SettingsStore } from "../../settings/main/settings.js";
import { normalizeBackgroundJobReport } from "./background-job-report.js";
import { withJobResultRoute } from "../domain/job-result-route.js";
import { createAiQuestionJobReport } from "../../ai/main/ai-question-job-report.js";
import { answerVerificationCounts } from "../../ai/main/answer-verification-jobs.js";
import { dynamicConversionCounts, hasDynamicConversionRedo } from "../../ai/main/dynamic-conversion-jobs.js";
import { detectContextsCounts } from "../../ai/main/detect-contexts-jobs.js";
import { answerCheckCounts } from "../../ai/main/answer-check-jobs.js";
import { convertLatexCounts } from "../../ai/main/convert-latex-jobs.js";
import { fixSymbolsCounts } from "../../ai/main/fix-symbols-jobs.js";
import { listedTranslateChoicesTasks, translateChoicesCounts } from "../../ai/main/translate-choices-jobs.js";
import { withGroupedContentV3 } from "../../topics/repository/content-source.js";
import { contentTopicDirectory } from "../../topics/repository/content-v2-repository.js";
import { archiveImportJobDescription, folderSelectionKey, parseArchiveImportRequest } from "../../source-pdf-sync/domain/source-pdf-browser.js";
import { quizQuestionPageRoute } from "../../v2/domain/quiz-question-page-route.js";

/** A question job opens its question on the quiz page (never the deprecated per-question page), with its draft once completed. */
function questionJobRoute(route: string, completedJobId?: string): string {
  const withJob = completedJobId ? `${route}${route.includes("?") ? "&" : "?"}aiJob=${encodeURIComponent(completedJobId)}` : route;
  return quizQuestionPageRoute(withJob) ?? withJob;
}

export function registerBackgroundJobsIpc(
  ipcMain: IpcMain,
  aiMigrationJobs: AiMigrationJobManager,
  dynamicQuestionAiJobs: DynamicQuestionAiJobManager,
  publishJobs: PublishJobManager,
  webDeploymentJobs: WebDeploymentJobManager,
  nativeDeploymentJobs: NativeDeploymentJobManager,
  fullReleaseJobs: FullReleaseJobManager,
  localWebRuntime: LocalWebRuntimeManager,
  appNativeRuntimeJobs: NativeDeploymentJobManager,
  localAppRuntime: LocalWebRuntimeManager,
  localDesignRuntime: LocalWebRuntimeManager,
  localWebProductionRuntime: LocalWebRuntimeManager,
  amcImportJobs: AmcImportJobManager,
  settings: SettingsStore,
  sourcePdfSyncJobs: SourcePdfSyncJobManager,
  repositoryRoot: () => Promise<string>,
  webGitJobs: WebGitJobManager,
  contestScheduleJobs: ContestScheduleJobManager,
) {
  const deploymentProduct = (value: unknown) => {
    if (value === undefined || value === "web") return "web" as const;
    if (value === "app") return "app" as const;
    throw new Error("Invalid deployment product.");
  };
  const snapshot = async () => {
    const [migration, questionAi, published, deployments, nativeDeployments, releases, appNativeJobs, amcImports, sourcePdfSyncs, webGitJobList, contestScheduleJobList] = await Promise.all([
      aiMigrationJobs.list(), dynamicQuestionAiJobs.list(), publishJobs.list(), webDeploymentJobs.list(), nativeDeploymentJobs.list(), fullReleaseJobs.list(), appNativeRuntimeJobs.list(), amcImportJobs.list(), sourcePdfSyncJobs.list(), webGitJobs.list(), contestScheduleJobs.list(),
    ]);
    const questionJobs = questionAi.jobs.filter(job => !job.input.context.handedOffFrom).map((job) => ({
      id: job.id,
      kind: "ai-question" as const,
      name: (job.input.context.conversationMode ? "AI conversation" : job.operation === "content-v3-migration" ? "Migrate content to v3" : job.operation === "archive-v3-import" ? "Import archive PDFs to V3" : job.operation === "pdf-create" ? "Create quiz from PDF" : job.operation === "pdf-reextract-images" ? (job.input.context.artworkMode === "remap"
        ? (job.input.context.locale === "vi" ? "Gán lại hình ảnh" : "Re-map quiz images")
        : (job.input.context.locale === "vi" ? "Trích xuất lại hình ảnh" : "Re-extract quiz images")) : job.operation === "pdf-reimport" ? "Reimport source PDF" : job.operation === "revise-static" ? "Revise static question" : job.operation === "answer"
        ? job.input.fixImages ? (job.input.solveQuestion === false ? "Fix question images" : "Fix images and solve question") : "Answer static question"
        : `${job.operation === "fix" ? "Fix" : job.operation === "regenerate" ? "Regenerate" : "Generate"} dynamic question`)
        + (!["content-v3-migration", "archive-v3-import", "pdf-create", "pdf-reimport", "pdf-reextract-images"].includes(job.operation)
          ? ` · ${String(job.input.context.title ?? job.input.context.quizId ?? "Quiz")} · Q${job.input.question.question_no}` : ""),
      description: job.operation === "content-v3-migration" ? String(job.input.context.title ?? "All topics") : job.operation === "archive-v3-import" ? archiveImportJobDescription(job.input.context) : ["pdf-create", "pdf-reimport", "pdf-reextract-images"].includes(job.operation)
        ? String(job.input.context.title ?? "Quiz")
        : `Question ${String(job.input.question.question_no)} · ${String(job.input.context.title ?? job.input.context.quizId ?? "Quiz")}`,
      status: job.status,
      completed: job.steps?.filter(step => step.status === "completed" || (["content-v3-migration", "archive-v3-import"].includes(job.operation) && step.status === "skipped")).length ?? (job.status === "completed" ? 1 : 0),
      total: job.steps?.length ?? 1,
      logs: job.logs,
      report: job.steps ? {
        operation: "run" as const, component: "ai-question" as const,
        startedAt: job.startedAt ?? job.createdAt, finishedAt: job.finishedAt,
        items: [], steps: job.steps,
      } : undefined,
      progressLabel: job.status === "running"
        ? job.steps?.find(step => step.status === "running")?.label ?? (job.operation === "pdf-reextract-images" ? (job.input.context.artworkMode === "remap" ? "Re-mapping source images" : "Re-extracting source images") : "AI is processing the question")
        : undefined,
      createdAt: job.createdAt,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
      // Imports and migrations link to what their tasks produced (see jobResultRoute); a question job to its question.
      route: job.resultRoute ?? (["content-v3-migration", "archive-v3-import"].includes(job.operation) ? undefined
        : questionJobRoute(job.input.route, job.status === "completed" || job.rejected ? job.id : undefined)),
      cancellable: ["queued", "running", ...(job.operation === "archive-v3-import" ? ["paused"] : [])].includes(job.status),
      pausable: job.operation === "archive-v3-import" && ["queued", "running"].includes(job.status),
      aiOperation: job.operation,
      aiImageFix: job.operation === "answer" && job.input.fixImages
        ? (job.input.solveQuestion === false ? "only" as const : "and-solve" as const) : undefined,
      aiQuestionNumber: String(job.input.question.question_no),
      aiRejected: job.rejected?.reasons ?? job.rejectedStaticChanges?.reasons ?? (job.draftStatus === "pending" ? job.previewConflicts : undefined),
      aiQuizTitle: String(job.input.context.title ?? job.input.context.quizId ?? "Quiz"),
      retryable: ["failed", "cancelled"].includes(job.status),
      error: job.error,
      aiProviders: job.aiProviders,
    }));
    const verifyLabel = (job: { scope?: string }) => job.scope === "verify-answers" ? "Answer verification" : undefined;
    const migrated = migration.jobs.map((job) => job.scope === "convert-dynamic" ? (() => {
      const counts = dynamicConversionCounts(job);
      const settings = (job.context.convertDynamic ?? {}) as { route?: string };
      return {
        id: job.id, kind: "ai-migrate" as const,
        name: `Convert to dynamic · ${job.quizTitle}`,
        description: `${(job.context.convertDynamic as { questions?: unknown[] } | undefined)?.questions?.length ? "Retry of flagged and failed · " : ""}${job.processed}/${job.total} quizzes · ${counts.converted} converted · ${counts.alreadyDynamic} already dynamic · ${counts.notPossible} flagged · ${counts.failed} failed · ${counts.notReviewed} not reviewed`,
        status: job.status, completed: job.processed, total: job.total,
        progressLabel: job.currentQuestion ?? `${job.processed}/${job.total}`,
        createdAt: job.createdAt, startedAt: job.startedAt, finishedAt: job.finishedAt,
        route: typeof settings.route === "string" && settings.route ? settings.route : undefined,
        cancellable: ["queued", "running", "paused"].includes(job.status),
        // Retry redoes only the flagged and failed questions, so a completed run that left some can retry too.
        retryable: ["failed", "cancelled"].includes(job.status) || (job.status === "completed" && hasDynamicConversionRedo(job)),
        error: job.errors.at(-1)?.message, aiProviders: job.aiProviders,
        report: createAiQuestionJobReport(job),
        logs: [
          { timestamp: job.createdAt, stream: "system" as const, message: "Dynamic conversion queued." },
          ...(job.startedAt ? [{ timestamp: job.startedAt, stream: "system" as const, message: "Dynamic conversion started." }] : []),
          ...job.errors.map(error => ({ timestamp: job.finishedAt ?? job.startedAt ?? job.createdAt, stream: "stderr" as const, message: `${error.questionNo}: ${error.message}` })),
          ...(job.finishedAt ? [{ timestamp: job.finishedAt, stream: "system" as const, message: `Dynamic conversion ${job.status}.` }] : []),
        ],
      };
    })() : job.scope === "check-answers" ? (() => {
      const counts = answerCheckCounts(job);
      const settings = (job.context.checkAnswers ?? {}) as { route?: string };
      return {
        id: job.id, kind: "ai-migrate" as const,
        name: `Check answers · ${job.quizTitle}`,
        description: `${job.processed}/${job.total} quizzes · ${counts.checked} checked · ${counts.replaced} replaced · ${counts.suggested} suggested · ${counts.contradicted} not used (explanation reaches another answer) · ${counts.applied} confirmed and applied · ${counts.updated} applied, not confirmed · ${counts.agrees} confirmed, unchanged · ${counts.unusable} can't be used · ${counts.unsolved} unsolved · ${counts.skipped} skipped · ${counts.failed} failed`,
        status: job.status, completed: job.processed, total: job.total,
        progressLabel: job.currentQuestion ?? `${job.processed}/${job.total}`,
        createdAt: job.createdAt, startedAt: job.startedAt, finishedAt: job.finishedAt,
        route: typeof settings.route === "string" && settings.route ? settings.route : undefined,
        cancellable: ["queued", "running", "paused"].includes(job.status),
        retryable: ["failed", "cancelled"].includes(job.status), error: job.errors.at(-1)?.message, aiProviders: job.aiProviders,
        report: createAiQuestionJobReport(job),
        logs: [
          { timestamp: job.createdAt, stream: "system" as const, message: "Answer check queued." },
          ...(job.startedAt ? [{ timestamp: job.startedAt, stream: "system" as const, message: "Answer check started." }] : []),
          ...job.errors.map(error => ({ timestamp: job.finishedAt ?? job.startedAt ?? job.createdAt, stream: "stderr" as const, message: `${error.questionNo}: ${error.message}` })),
          ...(job.finishedAt ? [{ timestamp: job.finishedAt, stream: "system" as const, message: `Answer check ${job.status}.` }] : []),
        ],
      };
    })() : job.scope === "convert-latex" ? (() => {
      const counts = convertLatexCounts(job);
      const settings = (job.context.convertLatex ?? {}) as { route?: string };
      return {
        id: job.id, kind: "ai-migrate" as const,
        name: `Convert LaTeX · ${job.quizTitle}`,
        description: `${job.processed}/${job.total} quizzes · ${counts.converted} converted · ${counts.unchanged} unchanged${counts.refused ? ` · ${counts.refused} not fully converted` : ""} · ${counts.dynamicUpdated} dynamic updated · ${counts.dynamicFailed} dynamic not updated · ${counts.failed} failed`,
        status: job.status, completed: job.processed, total: job.total,
        progressLabel: job.currentQuestion ?? `${job.processed}/${job.total}`,
        createdAt: job.createdAt, startedAt: job.startedAt, finishedAt: job.finishedAt,
        route: typeof settings.route === "string" && settings.route ? settings.route : undefined,
        cancellable: ["queued", "running", "paused"].includes(job.status),
        retryable: ["failed", "cancelled"].includes(job.status), error: job.errors.at(-1)?.message, aiProviders: job.aiProviders,
        report: createAiQuestionJobReport(job),
        logs: [
          { timestamp: job.createdAt, stream: "system" as const, message: "LaTeX conversion queued." },
          ...(job.startedAt ? [{ timestamp: job.startedAt, stream: "system" as const, message: "LaTeX conversion started." }] : []),
          ...job.errors.map(error => ({ timestamp: job.finishedAt ?? job.startedAt ?? job.createdAt, stream: "stderr" as const, message: `${error.questionNo}: ${error.message}` })),
          ...(job.finishedAt ? [{ timestamp: job.finishedAt, stream: "system" as const, message: `LaTeX conversion ${job.status}.` }] : []),
        ],
      };
    })() : job.scope === "fix-symbols" ? (() => {
      const counts = fixSymbolsCounts(job);
      const settings = (job.context.fixSymbols ?? {}) as { route?: string };
      return {
        id: job.id, kind: "ai-migrate" as const,
        name: `Fix wrong symbols · ${job.quizTitle}`,
        description: `${job.processed}/${job.total} quizzes · ${counts.corrected} corrected · ${counts.answersChanged} answers changed · ${counts.unchanged} match the page · ${counts.reviewed} already reviewed, not changed · ${counts.dynamicUpdated} dynamic updated · ${counts.dynamicFailed} dynamic not updated · ${counts.failed} failed`,
        status: job.status, completed: job.processed, total: job.total,
        progressLabel: job.currentQuestion ?? `${job.processed}/${job.total}`,
        createdAt: job.createdAt, startedAt: job.startedAt, finishedAt: job.finishedAt,
        route: typeof settings.route === "string" && settings.route ? settings.route : undefined,
        cancellable: ["queued", "running", "paused"].includes(job.status),
        retryable: ["failed", "cancelled"].includes(job.status), error: job.errors.at(-1)?.message, aiProviders: job.aiProviders,
        report: createAiQuestionJobReport(job),
        logs: [
          { timestamp: job.createdAt, stream: "system" as const, message: "Symbol fix queued." },
          ...(job.startedAt ? [{ timestamp: job.startedAt, stream: "system" as const, message: "Symbol fix started." }] : []),
          ...job.errors.map(error => ({ timestamp: job.finishedAt ?? job.startedAt ?? job.createdAt, stream: "stderr" as const, message: `${error.questionNo}: ${error.message}` })),
          ...(job.finishedAt ? [{ timestamp: job.finishedAt, stream: "system" as const, message: `Symbol fix ${job.status}.` }] : []),
        ],
      };
    })() : job.scope === "translate-choices" ? (() => {
      const counts = translateChoicesCounts(job);
      const report = createAiQuestionJobReport(job);
      const settings = (job.context.translateChoices ?? {}) as { route?: string };
      return {
        id: job.id, kind: "ai-migrate" as const,
        name: `Translate answer options · ${job.quizTitle}`,
        description: `${job.processed}/${job.total} quizzes · ${counts.translated} translated · ${counts.unchanged} need nothing${counts.vietnameseOnly ? ` · ${counts.vietnameseOnly} in Vietnamese only` : ""} · ${counts.dynamicUpdated} dynamic updated · ${counts.dynamicFailed} dynamic not updated · ${counts.failed} failed`,
        status: job.status, completed: job.processed, total: job.total,
        progressLabel: job.currentQuestion ?? `${job.processed}/${job.total}`,
        createdAt: job.createdAt, startedAt: job.startedAt, finishedAt: job.finishedAt,
        route: typeof settings.route === "string" && settings.route ? settings.route : undefined,
        cancellable: ["queued", "running", "paused"].includes(job.status),
        retryable: ["failed", "cancelled"].includes(job.status), error: job.errors.at(-1)?.message, aiProviders: job.aiProviders,
        report: { ...report, steps: listedTranslateChoicesTasks(report.steps) },
        logs: [
          { timestamp: job.createdAt, stream: "system" as const, message: "Option translation queued." },
          ...(job.startedAt ? [{ timestamp: job.startedAt, stream: "system" as const, message: "Option translation started." }] : []),
          ...job.errors.map(error => ({ timestamp: job.finishedAt ?? job.startedAt ?? job.createdAt, stream: "stderr" as const, message: `${error.questionNo}: ${error.message}` })),
          ...(job.finishedAt ? [{ timestamp: job.finishedAt, stream: "system" as const, message: `Option translation ${job.status}.` }] : []),
        ],
      };
    })() : job.scope === "detect-contexts" ? (() => {
      const counts = detectContextsCounts(job);
      const settings = (job.context.detectContexts ?? {}) as { route?: string; mode?: string };
      const action = settings.mode === "fix" ? "Context fix" : "Context detection";
      return {
        id: job.id, kind: "ai-migrate" as const,
        name: `${settings.mode === "fix" ? "Fix" : "Detect"} contexts · ${job.quizTitle}`,
        description: `${job.processed}/${job.total} quizzes · ${counts.contexts} contexts · ${counts.linked} questions linked · ${counts.fixed} re-solved with fixes · ${counts.unchanged} unchanged · ${counts.needsReview} need review · ${counts.failed} failed · ${counts.skipped} skipped`,
        status: job.status, completed: job.processed, total: job.total,
        progressLabel: job.currentQuestion ?? `${job.processed}/${job.total}`,
        createdAt: job.createdAt, startedAt: job.startedAt, finishedAt: job.finishedAt,
        route: typeof settings.route === "string" && settings.route ? settings.route : undefined,
        cancellable: ["queued", "running", "paused"].includes(job.status),
        retryable: ["failed", "cancelled"].includes(job.status), error: job.errors.at(-1)?.message, aiProviders: job.aiProviders,
        report: createAiQuestionJobReport(job),
        logs: [
          { timestamp: job.createdAt, stream: "system" as const, message: `${action} queued.` },
          ...(job.startedAt ? [{ timestamp: job.startedAt, stream: "system" as const, message: `${action} started.` }] : []),
          ...job.errors.map(error => ({ timestamp: job.finishedAt ?? job.startedAt ?? job.createdAt, stream: "stderr" as const, message: `${error.questionNo}: ${error.message}` })),
          ...(job.finishedAt ? [{ timestamp: job.finishedAt, stream: "system" as const, message: `${action} ${job.status}.` }] : []),
        ],
      };
    })() : job.scope === "verify-answers" ? (() => {
      const counts = answerVerificationCounts(job);
      const settings = (job.context.verifyAnswers ?? {}) as { route?: string; scope?: string };
      return {
        id: job.id, kind: "ai-migrate" as const,
        name: `Verify answers · ${job.quizTitle}`,
        description: `${job.processed}/${job.total} quizzes · ${counts.checked} checked · ${counts.fixed} answer fixed · ${counts.restyled} restyled · ${counts.verified} unchanged · ${counts.needsReview} need review · ${counts.dynamicUpdated} dynamic updated · ${counts.failed} failed`
          + (settings.scope === "images" ? " · image questions only" : ""),
        status: job.status, completed: job.processed, total: job.total,
        progressLabel: job.currentQuestion ?? `${job.processed}/${job.total}`,
        createdAt: job.createdAt, startedAt: job.startedAt, finishedAt: job.finishedAt,
        route: typeof settings.route === "string" && settings.route ? settings.route : undefined,
        cancellable: ["queued", "running", "paused"].includes(job.status),
        retryable: ["failed", "cancelled"].includes(job.status), error: job.errors.at(-1)?.message, aiProviders: job.aiProviders,
        report: createAiQuestionJobReport(job),
        logs: [
          { timestamp: job.createdAt, stream: "system" as const, message: `${verifyLabel(job)} queued.` },
          ...(job.startedAt ? [{ timestamp: job.startedAt, stream: "system" as const, message: `${verifyLabel(job)} started.` }] : []),
          ...job.errors.map(error => ({ timestamp: job.finishedAt ?? job.startedAt ?? job.createdAt, stream: "stderr" as const, message: `${error.questionNo}: ${error.message}` })),
          ...(job.finishedAt ? [{ timestamp: job.finishedAt, stream: "system" as const, message: `${verifyLabel(job)} ${job.status}.` }] : []),
        ],
      };
    })() : ({
      id: job.id, kind: "ai-migrate" as const,
      name: job.scope === "all-topics"
        ? "Generate AI · All topics"
        : job.scope === "topic"
        ? `Generate quizzes with AI · ${job.quizTitle}`
        : `Generate questions with AI · ${job.quizTitle}`,
      description: job.scope === "all-topics"
          ? `${job.processed}/${job.total} quizzes processed · ${job.succeeded} completed · ${job.failed} failed`
          : job.scope === "topic"
          ? `${job.processed}/${job.total} quizzes processed · ${job.succeeded} completed · ${job.failed} failed`
          : `${job.succeeded} generated · ${job.failed} failed · ${job.skippedImages + job.skippedVerified} skipped`,
      status: job.status, completed: job.processed, total: job.total,
      progressLabel: job.currentQuestion
        ? job.scope === "topic" || job.scope === "all-topics" ? job.currentQuestion : `Question ${job.currentQuestion}`
        : `${job.processed}/${job.total}`,
      createdAt: job.createdAt, startedAt: job.startedAt, finishedAt: job.finishedAt,
      route: job.scope === "all-topics"
        ? "/topics"
        : job.scope === "topic"
        ? `/topics/${encodeURIComponent(job.contestId)}`
        : `/topics/${encodeURIComponent(job.contestId)}/quizzes/${encodeURIComponent(job.quizId)}?tab=questions`,
      cancellable: ["queued", "running", "paused"].includes(job.status),
      retryable: ["failed", "cancelled"].includes(job.status), error: job.errors.at(-1)?.message, aiProviders: job.aiProviders,
      report: createAiQuestionJobReport(job),
      logs: [
        { timestamp: job.createdAt, stream: "system" as const, message: `${job.scope === "all-topics" ? "All-topic AI generation" : job.scope === "topic" ? "Topic AI generation" : "AI question generation"} queued.` },
        ...(job.startedAt ? [{ timestamp: job.startedAt, stream: "system" as const, message: `${job.scope === "all-topics" ? "All-topic AI generation" : job.scope === "topic" ? "Topic AI generation" : "AI question generation"} started.` }] : []),
        ...job.errors.map(error => ({ timestamp: job.finishedAt ?? job.startedAt ?? job.createdAt, stream: "stderr" as const, message: `${error.questionNo}: ${error.message}` })),
        ...(job.finishedAt ? [{ timestamp: job.finishedAt, stream: "system" as const, message: `${job.scope === "all-topics" ? "All-topic AI generation" : job.scope === "topic" ? "Topic AI generation" : "AI question generation"} ${job.status}.` }] : []),
      ],
    }));
    const withFallbackLogs = (job: BackgroundJob): BackgroundJob => {
      if (job.logs?.length || job.report?.steps.some(step => step.details.length)) return job;
      return {
        ...job,
        logs: [
          { timestamp: job.createdAt, stream: "system", message: `${job.name} queued.` },
          ...(job.startedAt ? [{ timestamp: job.startedAt, stream: "system" as const, message: `${job.name} started.` }] : []),
          ...(job.error ? [{ timestamp: job.finishedAt ?? job.startedAt ?? job.createdAt, stream: "stderr" as const, message: job.error }] : []),
          ...(job.finishedAt ? [{ timestamp: job.finishedAt, stream: "system" as const, message: `Job ${job.status}.` }] : []),
        ],
      };
    };
    // Question jobs record their route with the bare topic ID (content-v3/ikmc-main-cadet/…); V3 pages are addressed
    // by the topic's folder path (content-v3/IKMC/ikmc-main-cadet/…), so View result goes through the folder path.
    const root = await repositoryRoot().catch(() => undefined);
    const folders = new Map<string, Promise<string | undefined>>();
    const topicFolder = (topicId: string) => {
      if (!root) return Promise.resolve(undefined);
      let folder = folders.get(topicId);
      if (!folder) {
        folder = withGroupedContentV3(root, async () => {
          const directory = contentTopicDirectory(root, topicId);
          await fs.access(path.join(directory, "manifest.json")).catch(() => fs.access(path.join(directory, "topic.json")));
          const segments = path.relative(path.join(root, "content-v3"), directory).split(path.sep).filter(Boolean);
          if (segments[0] === "topics") segments.shift();
          return segments.map(encodeURIComponent).join("/");
        }).catch(() => undefined);
        folders.set(topicId, folder);
      }
      return folder;
    };
    await Promise.all(questionJobs.map(async job => {
      const match = job.route?.match(/^\/v2\/topics\/content-v3\/([a-z0-9_-]+)(\/quizzes\/.*)$/);
      if (!match) return;
      const folder = await topicFolder(match[1]);
      if (folder && folder !== match[1]) job.route = `/v2/topics/content-v3/${folder}${match[2]}`;
    }));
    // Jobs paused by an AI usage limit show when they resume and the limit message, and can still be cancelled.
    const waiting = new Map<string, { at: string; reason?: string }>([
      ...questionAi.jobs.filter(job => job.status === "paused" && job.autoResumeAt).map(job => [job.id, { at: job.autoResumeAt!, reason: job.error }] as const),
      ...migration.jobs.filter(job => job.status === "paused" && job.autoResumeAt).map(job => [job.id, { at: job.autoResumeAt!, reason: job.autoResumeReason }] as const),
    ]);
    const jobs = [...questionJobs, ...migrated, ...published, ...deployments, ...nativeDeployments, ...releases, ...appNativeJobs, ...amcImports, ...sourcePdfSyncs, ...webGitJobList, ...contestScheduleJobList]
      .map(job => {
        const wait = waiting.get(job.id);
        return wait ? { ...job, autoResumeAt: wait.at, cancellable: true, error: wait.reason ?? job.error } : job;
      })
      .map(normalizeBackgroundJobReport)
      .map(withFallbackLogs)
      // Rule: every job has a View result.
      .map(withJobResultRoute)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    return { aiConcurrency: migration.concurrency, jobs, nativeRuns: await nativeDeploymentJobs.runHistory() };
  };
  ipcMain.handle("jobs:list", snapshot);
  ipcMain.handle("jobs:archive-v3-import:start", async (_event, value: unknown) => {
    const request = parseArchiveImportRequest(value);
    // The route identifies the selection and provider, so a different import queues instead of
    // returning the running one.
    await dynamicQuestionAiJobs.start({
      operation: "archive-v3-import", question: {} as never, instructions: "",
      context: { ...request, title: archiveImportJobDescription(request) },
      route: `/v2/topics/source-pdfs?import=${folderSelectionKey(request)}`,
    });
    return snapshot();
  });
  ipcMain.handle("jobs:source-pdf-sync:start", async () => {
    await sourcePdfSyncJobs.start();
    return snapshot();
  });
  ipcMain.handle("jobs:retry-task", async (_event, jobId: unknown, taskId: unknown) => {
    if (typeof jobId !== "string" || typeof taskId !== "string") throw new Error("Invalid job or task ID.");
    await dynamicQuestionAiJobs.retryMigrationTask(jobId, taskId);
    return snapshot();
  });
  // Only a file a task itself names is opened, and only inside the quiz repository.
  ipcMain.handle("jobs:open-task-file", async (_event, jobId: unknown, taskId: unknown) => {
    if (typeof jobId !== "string" || typeof taskId !== "string") throw new Error("Invalid job or task ID.");
    const task = (await snapshot()).jobs.find((job) => job.id === jobId)?.report?.steps.find((step) => step.id === taskId);
    if (!task?.resultFile) throw new Error("This task has no file to open.");
    const root = path.resolve(await repositoryRoot());
    const file = path.resolve(root, task.resultFile);
    if (!file.startsWith(root + path.sep) || !(await fs.stat(file).catch(() => null))?.isFile()) throw new Error(`${task.resultFile} no longer exists.`);
    const error = await shell.openPath(file);
    if (error) throw new Error(error);
  });
  ipcMain.handle("jobs:clear-finished", async () => {
    await Promise.all([
      aiMigrationJobs.clearFinished(),
      dynamicQuestionAiJobs.clearFinished(),
      publishJobs.clearFinished(),
      webDeploymentJobs.clearFinished(),
      nativeDeploymentJobs.clearFinished(),
      fullReleaseJobs.clearFinished(),
      appNativeRuntimeJobs.clearFinished(),
      amcImportJobs.clearFinished(),
      sourcePdfSyncJobs.clearFinished(),
      webGitJobs.clearFinished(), contestScheduleJobs.clearFinished(),
    ]);
    return snapshot();
  });
  ipcMain.handle("deployment:start", async (_event, operation: unknown, component: unknown, target: unknown, product: unknown = "web") => {
    if (!(operation === "run" || operation === "run-device" || operation === "build" || operation === "deploy")) throw new Error("Invalid deployment operation.");
    if (!(component === "firebase" || component === "web" || component === "mobile-ios" || component === "mobile-android")) throw new Error("Invalid deployment component.");
    if (!(target === "development" || target === "staging" || target === "production")) throw new Error("Invalid deployment target.");
    const requestedProduct = deploymentProduct(product);
    if ((await fullReleaseJobs.list()).some(job => ["queued", "running", "paused"].includes(job.status))) {
      throw new Error("Wait for the active full release to finish before starting another deployment.");
    }
    if (component === "mobile-ios" || component === "mobile-android") {
      if (operation === "run-device" && requestedProduct !== "web") throw new Error("Connected-device runs are only available for GetGo Web native apps.");
      await (requestedProduct === "app" ? appNativeRuntimeJobs : nativeDeploymentJobs).start(operation, component === "mobile-ios" ? "ios" : "android", target);
    } else if (operation === "run" || operation === "run-device") {
      throw new Error("Simulator runs are only available for native apps.");
    } else {
      await webDeploymentJobs.start(operation, component, target);
    }
    return snapshot();
  });
  ipcMain.handle("deployment:state", async (_event, target: unknown) => {
    if (!(target === "development" || target === "staging" || target === "production")) throw new Error("Invalid deployment target.");
    const [state, iosSigning, nativeVersion] = await Promise.all([
      webDeploymentJobs.state(target),
      nativeDeploymentJobs.iosSigningState(target),
      nativeDeploymentJobs.versionState(),
    ]);
    return { ...state, iosSigning, nativeVersion };
  });
  ipcMain.handle("release:doctor", async (_event, target: unknown) => {
    if (!(target === "staging" || target === "production")) throw new Error("Full releases are available only for staging and production.");
    return fullReleaseJobs.doctor(target);
  });
  ipcMain.handle("release:start", async (_event, target: unknown, scope: unknown) => {
    if (!(target === "staging" || target === "production")) throw new Error("Full releases are available only for staging and production.");
    if (!(scope === "all" || scope === "web" || scope === "ios" || scope === "android")) throw new Error("Invalid release scope.");
    const componentJobs = [...await webDeploymentJobs.list(), ...await nativeDeploymentJobs.list()];
    if (componentJobs.some(job => ["queued", "running", "paused"].includes(job.status))) {
      throw new Error("Wait for active component deployments to finish before starting the full release.");
    }
    await fullReleaseJobs.start(target, scope);
    return snapshot();
  });
  ipcMain.handle("release:web:list", () => fullReleaseJobs.listWebReleases());
  ipcMain.handle("release:web:build-readiness", () => fullReleaseJobs.webBuildReadiness());
  ipcMain.handle("release:web:build", async (_event, note: unknown) => {
    if (note !== undefined && typeof note !== "string") throw new Error("Invalid build note.");
    if (typeof note === "string" && note.length > 500) throw new Error("Build notes cannot exceed 500 characters.");
    await fullReleaseJobs.startWebBuild(typeof note === "string" ? note : undefined);
    return snapshot();
  });
  ipcMain.handle("release:web:clear-failed-builds", async () => {
    await fullReleaseJobs.clearFailedBuilds();
    return snapshot();
  });
  ipcMain.handle("release:web:readiness", async (_event, target: unknown, releaseId: unknown) => {
    if (!(target === "staging" || target === "production")) throw new Error("Invalid release target.");
    if (typeof releaseId !== "string") throw new Error("Invalid release ID.");
    return fullReleaseJobs.webReleaseReadiness(target, releaseId);
  });
  ipcMain.handle("release:web:configure-apple-iap", async (_event, target: unknown) => {
    if (!(target === "staging" || target === "production")) throw new Error("Invalid release target.");
    await fullReleaseJobs.configureAppleIapSecret(target);
  });
  ipcMain.handle("release:web:configure-google-play-iap", async (_event, target: unknown) => {
    if (!(target === "staging" || target === "production")) throw new Error("Invalid release target.");
    await fullReleaseJobs.configureGooglePlayIapSecret(target);
  });
  ipcMain.handle("release:web:activate", async (_event, target: unknown, releaseId: unknown, bypassChecklist: unknown) => {
    if (!(target === "staging" || target === "production")) throw new Error("Invalid release target.");
    if (typeof releaseId !== "string") throw new Error("Invalid release ID.");
    if (bypassChecklist !== undefined && typeof bypassChecklist !== "boolean") throw new Error("Invalid checklist bypass.");
    await fullReleaseJobs.activateWeb(target, releaseId, bypassChecklist === true);
    return snapshot();
  });
  ipcMain.handle("release:web:promote", async (_event, releaseId: unknown) => {
    if (typeof releaseId !== "string") throw new Error("Invalid release ID.");
    await fullReleaseJobs.promoteWeb(releaseId);
    return snapshot();
  });
  ipcMain.handle("release:web:delete", async (_event, releaseId: unknown) => {
    if (typeof releaseId !== "string") throw new Error("Invalid release ID.");
    return fullReleaseJobs.deleteWebRelease(releaseId);
  });
  ipcMain.handle("release:web:rollback", async (_event, target: unknown, releaseId: unknown) => {
    if (!(target === "staging" || target === "production")) throw new Error("Web rollback is available only for staging and production.");
    if (typeof releaseId !== "string") throw new Error("Invalid release ID.");
    await fullReleaseJobs.rollbackWeb(target, releaseId);
    return snapshot();
  });
  ipcMain.handle("native-version:update", async (_event, increment: unknown) => {
    if (!(increment === "patch" || increment === "minor" || increment === "major")) throw new Error("Invalid native version increment.");
    return nativeDeploymentJobs.updateVersion(increment);
  });
  const runtime = (value: unknown) => {
    if (value === "design") return localDesignRuntime;
    if (value === "web-production") return localWebProductionRuntime;
    return deploymentProduct(value) === "app" ? localAppRuntime : localWebRuntime;
  };
  ipcMain.handle("local-web:state", (_event, runtimeId: unknown = "web") => runtime(runtimeId).state());
  ipcMain.handle("local-web:start", async (_event, runtimeId: unknown = "web", target: unknown = "development", protocol: unknown = "https") => {
    if (!(target === "development" || target === "staging" || target === "production")) throw new Error("Invalid deployment target.");
    if (!(protocol === "http" || protocol === "https")) throw new Error("Invalid local web protocol.");
    const result = await runtime(runtimeId).start("start", target, protocol);
    if (runtimeId === undefined || runtimeId === "web") await settings.update({ localWebProtocol: protocol });
    return result;
  });
  ipcMain.handle("local-web:restart", async (_event, runtimeId: unknown = "web", target: unknown = "development", protocol: unknown = "https") => {
    if (!(target === "development" || target === "staging" || target === "production")) throw new Error("Invalid deployment target.");
    if (!(protocol === "http" || protocol === "https")) throw new Error("Invalid local web protocol.");
    const result = await runtime(runtimeId).restart(target, protocol);
    if (runtimeId === undefined || runtimeId === "web") await settings.update({ localWebProtocol: protocol });
    return result;
  });
  ipcMain.handle("local-web:stop", (_event, runtimeId: unknown = "web") => runtime(runtimeId).stop());
  ipcMain.handle("native-project:open", (_event, platform: unknown, target: unknown, product: unknown = "web") => {
    if (!(platform === "ios" || platform === "android")) throw new Error("Invalid native platform.");
    if (!(target === "development" || target === "staging" || target === "production")) throw new Error("Invalid deployment target.");
    return (deploymentProduct(product) === "app" ? appNativeRuntimeJobs : nativeDeploymentJobs).open(platform, target);
  });
  for (const action of ["cancel", "pause", "resume", "retry", "delete"] as const)
    ipcMain.handle(`jobs:${action}`, async (_event, jobId: unknown) => {
      if (typeof jobId !== "string") throw new Error("Invalid job ID.");
      await Promise.all([aiMigrationJobs[action](jobId), dynamicQuestionAiJobs[action](jobId), publishJobs[action](jobId), webDeploymentJobs[action](jobId), nativeDeploymentJobs[action](jobId), fullReleaseJobs[action](jobId), appNativeRuntimeJobs[action](jobId), amcImportJobs[action](jobId), sourcePdfSyncJobs[action](jobId), webGitJobs[action](jobId), contestScheduleJobs[action](jobId)]);
      return snapshot();
    });
  return snapshot;
}
