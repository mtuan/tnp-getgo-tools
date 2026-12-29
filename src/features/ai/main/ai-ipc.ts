import { dialog, type IpcMain } from "electron";
import type { QuizQuestionRecord } from "../../../shared/domain/models.js";
import type { AiMigrationJobManager } from "./ai-migration-jobs.js";
import type { DynamicQuestionAiJobManager } from "./dynamic-question-ai-jobs.js";
import type { LocalAiService } from "./local-ai.js";
import { registerAiProviderSignInIpc } from "./ai-provider-sign-in.js";
import { assertRepositoryContentSafe } from "../../content-safety/repository/content-safety-repository.js";
import { isPdfQuizCreateRoute } from "../domain/pdf-quiz-create-input.js";
import { parseAnswerVerificationRequest } from "./answer-verification-jobs.js";
import { parseDynamicConversionRequest } from "./dynamic-conversion-jobs.js";
import { parseDetectContextsRequest } from "./detect-contexts-jobs.js";
import { registerAnswerChecksIpc } from "./answer-checks-ipc.js";
import { parseConvertLatexRequest } from "./convert-latex-jobs.js";
import { parseFixSymbolsRequest } from "./fix-symbols-jobs.js";
import { parseTranslateChoicesRequest } from "./translate-choices-jobs.js";

async function run<T>(operation: "generate" | "fix", action: () => Promise<T>): Promise<T> {
  try { return await action(); }
  catch (cause) {
    const error = cause instanceof Error ? cause : new Error(String(cause));
    console.error(`[GetGo Tools][AI IPC][${operation}] ${error.message}`);
    if (error.stack) console.error(error.stack);
    throw error;
  }
}

export function registerAiIpc(ipcMain: IpcMain, localAi: LocalAiService, jobs: AiMigrationJobManager, questionJobs: DynamicQuestionAiJobManager, repositoryRoot: () => Promise<string>) {
  ipcMain.handle("ai:pdf-quiz:choose-source", async (_event, locale: unknown) => {
    if (locale !== "en" && locale !== "vi") throw new Error("Invalid locale.");
    const selection = await dialog.showOpenDialog({
      title: locale === "vi" ? "Chọn PDF nguồn" : "Choose source PDF",
      properties: ["openFile"],
      filters: [{ name: "PDF documents", extensions: ["pdf"] }],
    });
    return selection.canceled ? null : selection.filePaths[0] ?? null;
  });
  const dynamicQuestion = (input: unknown, provider: "openai" | "cli") => {
    if (!input || typeof input !== "object") throw new Error("Invalid AI request.");
    const value = input as Record<string, unknown>;
    if (!value.question || typeof value.question !== "object" || Array.isArray(value.question)) throw new Error("A local question record is required.");
    if (value.context !== undefined && (!value.context || typeof value.context !== "object" || Array.isArray(value.context))) throw new Error("AI context must be an object.");
    if (value.instructions !== undefined && typeof value.instructions !== "string") throw new Error("AI instructions must be text.");
    return run("generate", async () => {
      const result = await localAi.createDynamicQuestionProposal({
        ...(value as { question: QuizQuestionRecord; context?: Record<string, unknown>; instructions?: string }),
        provider,
      });
      await assertRepositoryContentSafe(await repositoryRoot(), "AI-generated question", result);
      return result;
    });
  };
  ipcMain.handle("ai:dynamic-question", (_event, input: unknown) => dynamicQuestion(input, "openai"));
  ipcMain.handle("ai:dynamic-question:codex", (_event, input: unknown) => dynamicQuestion(input, "cli"));
  ipcMain.handle("ai:fix-dynamic-question", (_event, input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Invalid AI fix request.");
    const value = input as Record<string, unknown>;
    if (!value.originalQuestion || typeof value.originalQuestion !== "object" || Array.isArray(value.originalQuestion)) throw new Error("The immutable original question is required.");
    if (!value.currentCode || typeof value.currentCode !== "object" || Array.isArray(value.currentCode)) throw new Error("Current question code is required.");
    if (!value.currentSummary || typeof value.currentSummary !== "object" || Array.isArray(value.currentSummary)) throw new Error("Current AI summary is required.");
    if (typeof value.instructions !== "string" || !value.instructions.trim()) throw new Error("Fix instructions are required.");
    return run("fix", async () => {
      const result = await localAi.fixDynamicQuestion({
        ...(value as Parameters<typeof localAi.fixDynamicQuestion>[0]),
        provider: "cli",
      });
      await assertRepositoryContentSafe(await repositoryRoot(), "AI-generated question fix", result);
      return result;
    });
  });
  ipcMain.handle("ai:cancel-dynamic-question", () => localAi.cancelDynamicQuestionAi());
  registerAiProviderSignInIpc(ipcMain);
  ipcMain.handle("ai:question-job:start", (_event, input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Invalid dynamic question AI job.");
    const value = input as Record<string, unknown>;
    if (!(["generate", "regenerate", "fix", "answer", "revise-static", "pdf-create", "pdf-reimport", "pdf-reextract-images", "content-v3-migration"] as unknown[]).includes(value.operation))
      throw new Error("Invalid dynamic question AI operation.");
    if (!value.question || typeof value.question !== "object" || Array.isArray(value.question))
      throw new Error("A local question record is required.");
    if (!value.context || typeof value.context !== "object" || Array.isArray(value.context))
      throw new Error("AI context must be an object.");
    const artworkMode = (value.context as Record<string, unknown>).artworkMode;
    if (value.operation === "pdf-reextract-images" && artworkMode !== undefined
      && artworkMode !== "remap" && artworkMode !== "reextract" && artworkMode !== "ai")
      throw new Error("Invalid quiz image repair mode.");
    if (typeof value.instructions !== "string") throw new Error("AI instructions must be text.");
    if (typeof value.route !== "string" || !value.route.startsWith("/v2/")
      || (value.operation === "content-v3-migration"
        ? value.route !== "/v2/topics/content?scope=filtered" && !/^\/v2\/topics\/content(?:\/[a-z][a-z0-9_-]*)?$/.test(value.route)
        : value.operation === "pdf-create"
        ? !isPdfQuizCreateRoute(value.route)
        : value.operation === "pdf-reextract-images"
        ? !/^\/v2\/topics\/content-v3\/[A-Za-z0-9_%/-]+\/quizzes\/[a-z][a-z0-9_-]*$/.test(value.route)
        : value.operation === "pdf-reimport"
        ? !/^\/v2\/topics\/content(?:-v3)?\/[A-Za-z0-9_%/-]+\/quizzes\/[a-z][a-z0-9_-]*$/.test(value.route)
        : value.operation === "revise-static"
        ? !/^\/v2\/topics\/content(?:-v3)?\/[^/?#]+\/quizzes\/[^/?#]+\/[^/?#]+\/static$/.test(value.route)
        : value.operation === "answer" ? value.route.endsWith("/dynamic") : !value.route.endsWith("/dynamic")))
      throw new Error(value.operation === "revise-static" ? "A canonical static-question route is required." : value.operation === "answer" ? "A canonical question review route is required." : "A canonical dynamic-question route is required.");
    if (value.operation === "revise-static" && value.regenerateStatic !== undefined && typeof value.regenerateStatic !== "boolean")
      throw new Error("Invalid static question revision mode.");
    if ((value.operation === "answer" || value.operation === "revise-static" || value.operation === "pdf-reimport" || value.operation === "pdf-reextract-images") && typeof value.manifestPath !== "string")
      throw new Error("The quiz manifest path is required to answer a static question.");
    if (value.operation === "fix" && (!value.currentSummary || typeof value.currentSummary !== "object" || Array.isArray(value.currentSummary)))
      throw new Error("The current dynamic-question summary is required for a fix.");
    if (["fixImages", "solveQuestion", "updateText"].some(key => value[key] !== undefined && (value.operation !== "answer" || typeof value[key] !== "boolean"))
      || (value.operation === "answer" && value.solveQuestion !== true && value.fixImages !== true
        && value.updateText !== true && !String(value.instructions).trim()))
      throw new Error("Select a valid question AI action.");
    if (value.migrationTaskId !== undefined) throw new Error("Use the failed task retry action.");
    return questionJobs.start(value as unknown as Parameters<typeof questionJobs.start>[0]);
  });
  ipcMain.handle("ai:question-job:list", () => questionJobs.list());
  ipcMain.handle("ai:question-job:get", (_event, id: unknown) => {
    if (typeof id !== "string") throw new Error("Invalid dynamic question AI job ID.");
    return questionJobs.get(id);
  });
  ipcMain.handle("ai:question-job:resolve-draft", (_event, id: unknown, resolution: unknown) => {
    if (typeof id !== "string" || !(["saved", "discarded"] as unknown[]).includes(resolution))
      throw new Error("Invalid dynamic question AI draft resolution.");
    return questionJobs.resolveDraft(id, resolution as "saved" | "discarded");
  });
  ipcMain.handle("ai-migration:start", (_event, input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Invalid AI migration job.");
    const value = input as Record<string, unknown>;
    if (typeof value.manifestPath !== "string" || !value.context || typeof value.context !== "object" || Array.isArray(value.context)) throw new Error("A quiz manifest and context are required.");
    return jobs.start(value as { manifestPath: string; context: Record<string, unknown> });
  });
  ipcMain.handle("ai-migration:topic:start", (_event, input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Invalid topic AI migration job.");
    const value = input as Record<string, unknown>;
    if (typeof value.topicId !== "string" || typeof value.title !== "string")
      throw new Error("A topic ID and title are required.");
    return jobs.startTopic({ topicId: value.topicId, title: value.title });
  });
  ipcMain.handle("ai-migration:topics:start", (_event, input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Invalid all-topics AI migration job.");
    const topics = (input as Record<string, unknown>).topics;
    if (!Array.isArray(topics) || !topics.every((topic) => topic && typeof topic === "object"
      && typeof (topic as Record<string, unknown>).topicId === "string"
      && typeof (topic as Record<string, unknown>).title === "string"))
      throw new Error("Topic IDs and titles are required.");
    return jobs.startAllTopics({ topics: topics as Array<{ topicId: string; title: string }> });
  });
  ipcMain.handle("ai-migration:verify-answers:start", (_event, input: unknown) =>
    jobs.startAnswerVerification(parseAnswerVerificationRequest(input)));
  ipcMain.handle("ai-migration:detect-contexts:start", (_event, input: unknown) =>
    jobs.startDetectContexts(parseDetectContextsRequest(input)));
  registerAnswerChecksIpc(ipcMain, jobs, repositoryRoot);
  ipcMain.handle("ai-migration:convert-latex:start", (_event, input: unknown) =>
    jobs.startConvertLatex(parseConvertLatexRequest(input)));
  ipcMain.handle("ai-migration:fix-symbols:start", (_event, input: unknown) =>
    jobs.startFixSymbols(parseFixSymbolsRequest(input)));
  ipcMain.handle("ai-migration:translate-choices:start", (_event, input: unknown) =>
    jobs.startTranslateChoices(parseTranslateChoicesRequest(input)));
  ipcMain.handle("ai-migration:convert-dynamic:start", (_event, input: unknown) =>
    jobs.startDynamicConversion(parseDynamicConversionRequest(input)));
  ipcMain.handle("ai-migration:list", () => jobs.list());
  ipcMain.handle("ai-migration:concurrency", (_event, concurrency: unknown) => {
    if (typeof concurrency !== "number" || !Number.isInteger(concurrency)) throw new Error("Invalid job concurrency.");
    return jobs.setConcurrency(concurrency);
  });
  ipcMain.handle("ai-migration:cancel", (_event, jobId: unknown) => {
    if (typeof jobId !== "string") throw new Error("Invalid migration job.");
    return jobs.cancel(jobId);
  });
}
