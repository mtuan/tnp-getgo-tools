import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { validateAiAssetFormat } from "../domain/validate-ai-assets.js";
import { needsHighEffort, prepareCliAiPrompts } from "./cli-ai-prompts.js";
import { cliCommand, cliEnvironment, cliSupports } from "./cli-commands.js";
import type {
  GetGoStructuredAiRequest,
  GetGoStructuredAiResponse,
} from "@tnp/getgo-logics/authoring";

const outputLimit = 10 * 1024 * 1024;
const maxSharedSessionTurns = 12;
const outputReadyRetries = 10;
const outputReadyDelayMs = 20;
const outputPollIntervalMs = 100;

export { onDemandValidationPolicy, withOnDemandValidationPolicy } from "./cli-ai-prompts.js";

type CodexRunResult = { output: string; sessionId?: string };
type SharedSession = { id: string; turns: number };

const sharedSessions = new Map<string, SharedSession>();
const sharedSessionQueues = new Map<string, Promise<void>>();

export class CodexEventCollector {
  private remainder = "";
  threadId?: string;
  errorMessage?: string;
  constructor(private readonly onActivity?: (message: string) => void) {}

  private inspect(line: string): boolean | null {
    let event: Record<string, unknown>;
    try { event = JSON.parse(line) as Record<string, unknown>; }
    catch { return null; }
    if (event.type === "turn.started") this.onActivity?.("Codex started processing the request.");
    if (event.type === "turn.completed") this.onActivity?.("Codex finished processing the request.");
    if (event.type === "item.completed" && event.item && typeof event.item === "object") {
      const type = (event.item as Record<string, unknown>).type;
      if (type === "command_execution") this.onActivity?.("Codex completed a workspace inspection command.");
      if (type === "agent_message") this.onActivity?.("Codex emitted a response.");
    }
    if (event.type === "thread.started" && typeof event.thread_id === "string")
      this.threadId = event.thread_id;
    if (event.type === "error" && typeof event.message === "string")
      this.errorMessage = event.message;
    if (event.type === "turn.failed" && event.error && typeof event.error === "object") {
      const message = (event.error as Record<string, unknown>).message;
      if (typeof message === "string") this.errorMessage = message;
    }
    if (event.type === "turn.failed" && event.error && typeof event.error === "object") {
      const message = (event.error as Record<string, unknown>).message;
      if (typeof message === "string") this.errorMessage = message;
    }
    return event.type === "turn.completed";
  }

  push(chunk: string): boolean {
    const lines = `${this.remainder}${chunk}`.split("\n");
    this.remainder = lines.pop() ?? "";
    let completed = false;
    for (const line of lines) {
      if (this.inspect(line)) completed = true;
    }
    const finalEvent = this.inspect(this.remainder);
    if (finalEvent !== null) this.remainder = "";
    if (finalEvent) completed = true;
    return completed;
  }
}

async function readCompletedOutput(outputPath: string): Promise<string> {
  let lastCause: unknown;
  for (let attempt = 0; attempt < outputReadyRetries; attempt += 1) {
    try {
      const output = await fs.readFile(outputPath, "utf8");
      JSON.parse(output);
      return output;
    } catch (cause) {
      lastCause = cause;
      await new Promise(resolve => setTimeout(resolve, outputReadyDelayMs));
    }
  }
  throw lastCause;
}

async function inSharedSession<T>(
  contextKey: string | null,
  action: () => Promise<T>,
): Promise<T> {
  if (!contextKey) return action();
  const previous = sharedSessionQueues.get(contextKey) ?? Promise.resolve();
  let release: () => void = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queued = previous.catch(() => undefined).then(() => pending);
  sharedSessionQueues.set(contextKey, queued);
  await previous.catch(() => undefined);
  try {
    return await action();
  } finally {
    release();
    if (sharedSessionQueues.get(contextKey) === queued)
      sharedSessionQueues.delete(contextKey);
  }
}

/** Turns a caller-keyed session (context.sessionKey) is resumed for before a fresh one starts, so old questions don't pile up. */
const maxKeyedSessionTurns = 6;

function quizContextKey(request: GetGoStructuredAiRequest): string | null {
  const keyed = callerSessionKey(request);
  if (keyed) return keyed;
  if (/^getgo-(static-(answer|revision)|pdf-reimport|qb-v3-batch)/.test(request.promptCacheKey)) return null;
  const payload = request.payload as Record<string, unknown>;
  const context = payload.context;
  if (!context || typeof context !== "object" || Array.isArray(context)) return null;
  const value = context as Record<string, unknown>;
  if (value.dynamicCodeConversation === true) return null;
  return typeof value.contestId === "string" && typeof value.quizId === "string"
    ? `${value.contestId}/${value.quizId}`
    : null;
}

/**
 * A caller that runs many unattended Dynamic conversation turns for one quiz (the answer check's dynamic sync) names a
 * session in context.sessionKey, so Codex reads the conversion skill and helper code once and resumes for later questions.
 */
function callerSessionKey(request: GetGoStructuredAiRequest): string | null {
  const context = (request.payload as Record<string, unknown>).context;
  if (!context || typeof context !== "object" || Array.isArray(context)) return null;
  const key = (context as Record<string, unknown>).sessionKey;
  return typeof key === "string" && key ? `keyed:${key}` : null;
}

function sessionUnavailable(cause: unknown): boolean {
  const message = cause instanceof Error ? cause.message.toLowerCase() : "";
  return message.includes("session") && (
    message.includes("not found") ||
    message.includes("does not exist") ||
    message.includes("could not resume")
  );
}

const defaultTimeoutMs = 10 * 60_000;
/** Answer checks (/verify-answer and random-variant solving) see only question data and finish in seconds. */
const quickCheckTimeoutMs = 3 * 60_000;

class CodexTimeoutError extends Error {}

export class CodexCliAiProvider {
  /** Every running CLI process; parallel jobs can run several at once. */
  private readonly activeProcesses = new Set<ChildProcessWithoutNullStreams>();

  constructor(private readonly workspacePath: string) {}

  cancel() {
    for (const child of this.activeProcesses) child.kill("SIGTERM");
  }

  async generate(request: GetGoStructuredAiRequest, onActivity?: (message: string) => void): Promise<GetGoStructuredAiResponse> {
    const contextKey = quizContextKey(request);
    return inSharedSession(contextKey, () => this.generateInSession(request, contextKey, onActivity));
  }

  private async generateInSession(
    request: GetGoStructuredAiRequest,
    contextKey: string | null,
    onActivity?: (message: string) => void,
  ): Promise<GetGoStructuredAiResponse> {
    const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-codex-question-"));
    const schemaPath = path.join(temporaryDirectory, "output-schema.json");
    const outputPath = path.join(temporaryDirectory, "proposal.json");
    await fs.writeFile(schemaPath, JSON.stringify(request.outputSchema));
    const sharedSession = contextKey ? sharedSessions.get(contextKey) : undefined;
    const turnLimit = contextKey?.startsWith("keyed:") ? maxKeyedSessionTurns : maxSharedSessionTurns;
    const sessionId = sharedSession && sharedSession.turns < turnLimit
      ? sharedSession.id
      : undefined;
    if (contextKey && sharedSession && !sessionId) sharedSessions.delete(contextKey);
    const { focusedFix, imagePaths, taskPrompt, continuationPrompt } = await prepareCliAiPrompts(request, temporaryDirectory, this.workspacePath);
    const quickCheck = request.promptCacheKey.startsWith("getgo-static-answer-verify");
    // Older Codex releases have no --effort option and take the config key instead.
    const effort = !needsHighEffort(request) ? []
      : await cliSupports("codex", "--effort", ["exec"]) ? ["--effort", "high"] : ["-c", 'model_reasoning_effort="high"'];
    const timeoutMs = quickCheck && !effort.length ? quickCheckTimeoutMs : defaultTimeoutMs;
    try {
      let result: CodexRunResult;
      try {
        result = await this.runCodex(schemaPath, outputPath, sessionId ? continuationPrompt : taskPrompt, sessionId, imagePaths, onActivity, focusedFix, timeoutMs, effort)
          // A question-only check normally answers in seconds; a run that hangs is retried once instead of waiting.
          .catch(cause => quickCheck && cause instanceof CodexTimeoutError
            ? this.runCodex(schemaPath, outputPath, taskPrompt, undefined, imagePaths, onActivity, focusedFix, timeoutMs, effort)
            : Promise.reject(cause));
      } catch (cause) {
        if (!sessionId || !sessionUnavailable(cause)) throw cause;
        sharedSessions.delete(contextKey!);
        result = await this.runCodex(schemaPath, outputPath, taskPrompt, undefined, imagePaths, onActivity, focusedFix, timeoutMs, effort);
      }
      if (contextKey && result.sessionId) sharedSessions.set(contextKey, {
        id: result.sessionId,
        turns: sessionId ? (sharedSession?.turns ?? 0) + 1 : 1,
      });
      let output: unknown = JSON.parse(result.output);
      try { validateAiAssetFormat(output); }
      catch (cause) {
        onActivity?.("Repairing invalid AI image references before accepting the result.");
        result = await this.runCodex(schemaPath, outputPath,
          `${taskPrompt}\n\nThe previous output failed validation: ${String(cause)}\nReturn corrected complete JSON. Only use existing asset files. Never substitute descriptive placeholders for images.`,
          focusedFix ? undefined : result.sessionId, imagePaths, onActivity, focusedFix, timeoutMs, effort);
        output = JSON.parse(result.output);
        validateAiAssetFormat(output);
      }
      return {
        output,
        model: "codex-cli",
        usage: {
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          cachedInputTokens: 0,
          cacheWriteTokens: 0,
        },
      };
    } finally {
      await fs.rm(temporaryDirectory, { recursive: true, force: true });
    }
  }

  private async runCodex(schemaPath: string, outputPath: string, prompt: string, sessionId?: string, imagePaths: string[] = [], onActivity?: (message: string) => void, focusedFix = false, timeoutMs = defaultTimeoutMs, effort: string[] = []): Promise<CodexRunResult> {
    const command = await cliCommand("codex");
    return new Promise((resolve, reject) => {
      const quizRepository = path.resolve(this.workspacePath, "../tnp-getgo-quizzes");
      const sourceOnly = prompt.includes('"sourceOnly":true');
      const cwd = sourceOnly ? path.dirname(schemaPath) : this.workspacePath;
      const sharedArguments = [
        "--json",
        ...imagePaths.flatMap(imagePath => ["--image", imagePath]),
        "--output-schema", schemaPath,
        "--output-last-message", outputPath,
        "-",
      ];
      const argumentsForRun = sessionId
        // A resumed thread keeps its saved approval policy, which `codex exec` would reject unattended.
        ? ["exec", "resume", sessionId, "-c", 'approval_policy="never"', ...(focusedFix && !effort.length ? ["-c", 'model_reasoning_effort="low"'] : effort), ...sharedArguments]
        : [
            "exec",
            ...(focusedFix && !effort.length ? ["-c", 'model_reasoning_effort="low"'] : effort),
            "--sandbox", prompt.includes('"conversationMode":true') ? "workspace-write" : "read-only",
            "--cd", cwd,
            ...(sourceOnly ? ["--skip-git-repo-check", "--disable", "shell_tool", "--disable", "unified_exec"] : ["--add-dir", quizRepository]),
            ...sharedArguments,
          ];
      const child = spawn(command, argumentsForRun, { cwd, stdio: ["pipe", "pipe", "pipe"], env: cliEnvironment() });
      this.activeProcesses.add(child);
      let stderr = "";
      let stdout = "";
      let settled = false;
      let checkingOutput = false;
      const events = new CodexEventCollector(onActivity);
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; child.kill("SIGTERM"); }, timeoutMs);
      const finish = (output: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearInterval(outputPoll);
        resolve({ output, sessionId: events.threadId ?? sessionId });
        child.kill("SIGTERM");
      };
      const finishFromOutput = async () => {
        if (settled || checkingOutput) return;
        checkingOutput = true;
        try {
          const output = await fs.readFile(outputPath, "utf8");
          JSON.parse(output);
          finish(output);
        } catch {
          // The output file is absent or incomplete while Codex is still working.
        } finally {
          checkingOutput = false;
        }
      };
      const outputPoll = setInterval(() => void finishFromOutput(), outputPollIntervalMs);
      child.stdout.on("data", (chunk: Buffer) => {
        const text = chunk.toString();
        if (stdout.length < outputLimit) stdout += text;
        if (!settled && events.push(text)) void finishFromOutput();
      });
      child.stderr.on("data", (chunk: Buffer) => {
        if (stderr.length < outputLimit) stderr += chunk.toString();
      });
      child.on("error", (cause) => {
        if (!settled) reject(new Error(`Codex CLI could not start: ${cause.message}`, { cause }));
      });
      child.on("close", async (code, signal) => {
        clearTimeout(timer);
        clearInterval(outputPoll);
        this.activeProcesses.delete(child);
        if (settled) return;
        if (timedOut) return reject(new CodexTimeoutError(`Codex CLI timed out after ${Math.round(timeoutMs / 60_000)} minutes.`));
        if (signal === "SIGTERM") return reject(new Error("AI request cancelled."));
        try {
          const output = await readCompletedOutput(outputPath);
          settled = true;
          resolve({
            output,
            sessionId: events.threadId ?? sessionId,
          });
        } catch (cause) {
          if (code !== 0) return reject(new Error([
            events.errorMessage || "Codex could not complete the request.",
            `Exit code: ${code ?? "unknown"}${signal ? `; signal: ${signal}` : ""}`,
            ...(stderr.trim() ? ["Diagnostic output:", stderr.trim()] : []),
          ].join("\n"), { cause }));
          reject(new Error("Codex CLI did not return a dynamic-question proposal.", { cause }));
        }
      });
      child.stdin.end(prompt);
    });
  }
}
