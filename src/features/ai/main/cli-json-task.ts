import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { GetGoStructuredAiRequest, GetGoStructuredAiResponse } from "@tnp/getgo-logics/authoring";
import type { AiCliProviderId, AiCliProviderPreference } from "../../../shared/domain/ai-cli-provider.js";
import { CliAiProviderRouter, type CliAiProvider } from "./cli-ai-provider.js";
import { cliCommand, cliEnvironment } from "./cli-commands.js";
import { ClaudeEventCollector, parseClaudeJsonOutput } from "./claude-code-events.js";

/**
 * A read-only, general-purpose AI task outside quiz authoring (summaries, analyses): the prompt plus a JSON
 * Schema go to Codex or Claude Code, which may read files in `cwd` but never edit them or run commands.
 */
export interface CliJsonTask {
  cwd: string;
  prompt: string;
  schema: Record<string, unknown>;
  preference(): AiCliProviderPreference | Promise<AiCliProviderPreference>;
  timeoutMs?: number;
}

const outputLimit = 4 * 1024 * 1024;

function collectProcess(child: ChildProcessWithoutNullStreams, timeoutMs: number, label: string, onStdout?: (text: string) => void) {
  return new Promise<{ code: number | null; stderr: string }>((resolve, reject) => {
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGTERM"); }, timeoutMs);
    // Whole characters only: a chunk can end in the middle of a Vietnamese letter.
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => onStdout?.(chunk));
    child.stderr.on("data", (chunk: Buffer) => { if (stderr.length < outputLimit) stderr += chunk.toString(); });
    child.on("error", (cause) => { clearTimeout(timer); reject(new Error(`${label} could not start: ${cause.message}`, { cause })); });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (timedOut) return reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 60_000)} minutes.`));
      if (signal === "SIGTERM") return reject(new Error("AI request cancelled."));
      resolve({ code, stderr });
    });
  });
}

class CodexJsonProvider implements CliAiProvider {
  private readonly active = new Set<ChildProcessWithoutNullStreams>();
  constructor(private readonly cwd: string, private readonly timeoutMs: number) {}
  cancel() { for (const child of this.active) child.kill("SIGTERM"); }

  async generate(request: GetGoStructuredAiRequest): Promise<GetGoStructuredAiResponse> {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-codex-task-"));
    try {
      const schemaPath = path.join(directory, "schema.json");
      const outputPath = path.join(directory, "output.json");
      await fs.writeFile(schemaPath, JSON.stringify(request.outputSchema));
      const child = spawn(await cliCommand("codex"), [
        "exec", "--sandbox", "read-only", "--cd", this.cwd, "--skip-git-repo-check",
        "--output-schema", schemaPath, "--output-last-message", outputPath, "-",
      ], { cwd: this.cwd, stdio: ["pipe", "pipe", "pipe"], env: cliEnvironment() });
      this.active.add(child);
      child.stdin.end(request.systemPrompt);
      const { code, stderr } = await collectProcess(child, this.timeoutMs, "Codex CLI").finally(() => this.active.delete(child));
      const output = await fs.readFile(outputPath, "utf8").catch(() => "");
      if (!output) throw new Error([`Codex could not complete the request (exit code ${code ?? "unknown"}).`, stderr.trim()].filter(Boolean).join("\n"));
      return { output: JSON.parse(output), model: "codex-cli" };
    } finally {
      await fs.rm(directory, { recursive: true, force: true });
    }
  }
}

class ClaudeJsonProvider implements CliAiProvider {
  private readonly active = new Set<ChildProcessWithoutNullStreams>();
  constructor(private readonly cwd: string, private readonly timeoutMs: number) {}
  cancel() { for (const child of this.active) child.kill("SIGTERM"); }

  async generate(request: GetGoStructuredAiRequest): Promise<GetGoStructuredAiResponse> {
    const prompt = [
      request.systemPrompt,
      "",
      "Final answer format: reply with exactly one JSON object and nothing else (no Markdown fences or commentary). It must validate against this JSON Schema:",
      JSON.stringify(request.outputSchema),
    ].join("\n");
    const child = spawn(await cliCommand("claude-code"), [
      "-p", "--output-format", "stream-json", "--verbose", "--strict-mcp-config",
      "--allowedTools", "Read", "Grep", "Glob",
      "--disallowedTools", "Edit", "Write", "NotebookEdit", "Bash", "WebFetch", "WebSearch",
    ], { cwd: this.cwd, stdio: ["pipe", "pipe", "pipe"], env: cliEnvironment() });
    this.active.add(child);
    const events = new ClaudeEventCollector();
    child.stdin.end(prompt);
    const { code, stderr } = await collectProcess(child, this.timeoutMs, "Claude Code CLI", (text) => events.push(text)).finally(() => this.active.delete(child));
    events.flush();
    const result = events.result;
    if (!result || result.isError) throw new Error([result?.message || `Claude Code could not complete the request (exit code ${code ?? "unknown"}).`, stderr.trim()].filter(Boolean).join("\n"));
    return { output: result.structuredOutput ?? parseClaudeJsonOutput(result.message), model: "claude-code" };
  }
}

/** Starts a task; `result` resolves with the JSON output and the provider that produced it. */
export function runCliJsonTask(task: CliJsonTask) {
  const timeoutMs = task.timeoutMs ?? 5 * 60_000;
  let provider: AiCliProviderId | undefined;
  const router = new CliAiProviderRouter(task.cwd, {
    preference: task.preference,
    onProvider: (event) => { provider = event.provider; },
    providers: { codex: new CodexJsonProvider(task.cwd, timeoutMs), "claude-code": new ClaudeJsonProvider(task.cwd, timeoutMs) },
  });
  const result = router.generate({
    systemPrompt: task.prompt,
    promptCacheKey: "getgo-cli-json-task",
    payload: { task: "json-task", currentDate: new Date().toISOString(), administratorInstructions: "" },
    outputSchema: task.schema,
  }).then((response) => ({ output: response.output, provider }));
  return { result, cancel: () => router.cancel() };
}
