import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { GetGoStructuredAiRequest, GetGoStructuredAiResponse } from "@tnp/getgo-logics/authoring";
import { aiCliProviderModels } from "../../../shared/domain/ai-cli-provider.js";
import { validateAiAssetFormat } from "../domain/validate-ai-assets.js";
import { prepareCliAiPrompts } from "./cli-ai-prompts.js";
import { cliCommand, cliEnvironment } from "./cli-commands.js";
import { ClaudeEventCollector, parseClaudeJsonOutput } from "./claude-code-events.js";

const outputLimit = 10 * 1024 * 1024;
const timeoutMs = 10 * 60_000;
const readOnlyTools = ["Read", "Grep", "Glob"];
const writeTools = ["Edit", "Write", "Bash"];
const blockedReadOnlyTools = ["Edit", "Write", "NotebookEdit", "Bash", "WebFetch", "WebSearch"];

type ClaudeRunResult = { output: unknown; sessionId?: string };
const maxQuizSessionTurns = 6;

function missingClaudeSession(cause: unknown): boolean {
  return cause instanceof Error && /no conversation found|session[^\n]*(?:not found|does not exist|could not be resumed)/i.test(cause.message);
}

let jsonSchemaSupport: Promise<boolean> | undefined;

/** Newer Claude Code releases enforce structured output with --json-schema; older ones rely on the prompt. */
function supportsJsonSchema(): Promise<boolean> {
  jsonSchemaSupport ??= cliCommand("claude-code").then(command => new Promise<boolean>(resolve => {
    const child = spawn(command, ["--help"], { stdio: ["ignore", "pipe", "ignore"], env: cliEnvironment() });
    let help = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), 10_000);
    child.stdout.on("data", (chunk: Buffer) => { help += chunk.toString(); });
    child.on("error", () => { clearTimeout(timer); resolve(false); });
    child.on("close", () => { clearTimeout(timer); resolve(help.includes("--json-schema")); });
  }));
  return jsonSchemaSupport;
}

/** Codex invokes skills as `$name`. Claude Code reads the same repository-owned SKILL.md files directly. */
export async function withClaudeSkillReferences(prompt: string, workspacePath: string): Promise<{ prompt: string; directories: string[] }> {
  const names = [...new Set([...prompt.matchAll(/\$(getgo-[a-z0-9-]+)/g)].map(match => match[1]))];
  const directories: string[] = [];
  let next = prompt;
  for (const name of names) {
    const candidates = [path.join(workspacePath, ".codex/skills", name), path.join(os.homedir(), ".codex/skills", name)];
    let found: string | undefined;
    for (const candidate of candidates) {
      if (await fs.access(path.join(candidate, "SKILL.md")).then(() => true, () => false)) { found = candidate; break; }
    }
    if (found) directories.push(found);
    const reference = found
      ? `the ${name} skill (read and follow ${path.join(found, "SKILL.md")} before starting)`
      : `the ${name} skill`;
    next = next.split(`$${name}`).join(reference);
  }
  return { prompt: next, directories };
}

function claudePrompt(prompt: string, schema: unknown, imagePaths: string[]): string {
  return [
    prompt,
    ...(imagePaths.length ? ["", "Attached source images. Open each one with the Read tool before answering:", ...imagePaths.map(file => `- ${file}`)] : []),
    "",
    "Final answer format: reply with exactly one JSON object and nothing else (no Markdown fences or commentary). It must validate against this JSON Schema:",
    JSON.stringify(schema),
  ].join("\n");
}

export class ClaudeCodeCliAiProvider {
  /** Every running CLI process; parallel jobs can run several at once. */
  private readonly activeProcesses = new Set<ChildProcessWithoutNullStreams>();
  private readonly quizSessions = new Map<string, { id: string; turns: number }>();

  constructor(private readonly workspacePath: string) {}

  cancel() {
    for (const child of this.activeProcesses) child.kill("SIGTERM");
  }

  async generate(request: GetGoStructuredAiRequest, onActivity?: (message: string) => void): Promise<GetGoStructuredAiResponse> {
    const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-claude-question-"));
    try {
      const { focusedFix, imagePaths, taskPrompt, continuationPrompt } = await prepareCliAiPrompts(request, temporaryDirectory, this.workspacePath);
      const context = request.payload.context;
      const key = context?.dynamicCodeConversation === true && typeof context.sessionKey === "string" ? context.sessionKey : undefined;
      const previous = key ? this.quizSessions.get(key) : undefined;
      let sessionId = previous && previous.turns < maxQuizSessionTurns ? previous.id : undefined;
      let turns = sessionId ? previous!.turns : 0;
      const skills = await withClaudeSkillReferences(taskPrompt, this.workspacePath);
      const directories = [...skills.directories, temporaryDirectory];
      const writable = taskPrompt.includes('"conversationMode":true');
      const scopedImages = taskPrompt.includes('"sourceOnly":true') ? await Promise.all(imagePaths.map(async (file, index) => {
        const destination = path.join(temporaryDirectory, `${index}-${path.basename(file)}`);
        await fs.copyFile(file, destination);
        return destination;
      })) : imagePaths;
      const run = (prompt: string, resume?: string) => this.runClaude(
        claudePrompt(prompt, request.outputSchema, scopedImages), request.outputSchema, directories, writable, onActivity, resume,
      );
      let result: ClaudeRunResult;
      try {
        result = await run(sessionId ? continuationPrompt : skills.prompt, sessionId);
      } catch (cause) {
        if (!sessionId || !missingClaudeSession(cause)) throw cause;
        this.quizSessions.delete(key!);
        sessionId = undefined;
        turns = 0;
        result = await run(skills.prompt);
      }
      turns++;
      try { validateAiAssetFormat(result.output); }
      catch (cause) {
        onActivity?.("Repairing invalid AI image references before accepting the result.");
        const resume = (!focusedFix || key) && turns < maxQuizSessionTurns ? result.sessionId : undefined;
        const repair = `The previous output failed validation: ${String(cause)}\nReturn corrected complete JSON. Only use existing asset files. Never substitute descriptive placeholders for images.`;
        result = await run(resume ? repair : `${skills.prompt}\n\n${repair}`, resume);
        turns = resume ? turns + 1 : 1;
        validateAiAssetFormat(result.output);
      }
      if (key && result.sessionId) this.quizSessions.set(key, { id: result.sessionId, turns });
      return {
        output: result.output,
        model: aiCliProviderModels["claude-code"],
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0 },
      };
    } finally {
      await fs.rm(temporaryDirectory, { recursive: true, force: true });
    }
  }

  private async runClaude(prompt: string, schema: unknown, directories: string[], writable: boolean, onActivity?: (message: string) => void, sessionId?: string): Promise<ClaudeRunResult> {
    const quizRepository = path.resolve(this.workspacePath, "../tnp-getgo-quizzes");
    const sourceOnly = prompt.includes('"sourceOnly":true');
    const sourceImages = sourceOnly && prompt.includes("Attached source images.");
    const cwd = sourceOnly ? directories.at(-1)! : this.workspacePath;
    const args = [
      "-p", "--output-format", "stream-json", "--verbose", "--strict-mcp-config",
      ...(await supportsJsonSchema() ? ["--json-schema", JSON.stringify(schema)] : []),
      ...(sessionId ? ["--resume", sessionId] : []),
      ...(sourceOnly ? ["--permission-mode", "dontAsk", "--tools", sourceImages ? "Read" : "",
        ...(sourceImages ? ["--allowedTools", `Read(/${cwd}/**)`] : [])] : [
        "--add-dir", quizRepository, ...directories,
        "--allowedTools", ...(writable ? [...readOnlyTools, ...writeTools] : readOnlyTools),
        ...(writable ? ["--permission-mode", "acceptEdits"] : ["--disallowedTools", ...blockedReadOnlyTools]),
      ]),
    ];
    const command = await cliCommand("claude-code");
    return new Promise((resolve, reject) => {
      const child = spawn(command, args, { cwd, stdio: ["pipe", "pipe", "pipe"], env: cliEnvironment() });
      this.activeProcesses.add(child);
      const events = new ClaudeEventCollector(onActivity);
      let stderr = "";
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; child.kill("SIGTERM"); }, timeoutMs);
      child.stdout.on("data", (chunk: Buffer) => events.push(chunk.toString()));
      child.stderr.on("data", (chunk: Buffer) => { if (stderr.length < outputLimit) stderr += chunk.toString(); });
      child.on("error", cause => reject(new Error(`Claude Code CLI could not start: ${cause.message}`, { cause })));
      child.on("close", (code, signal) => {
        clearTimeout(timer);
        this.activeProcesses.delete(child);
        events.flush();
        if (timedOut) return reject(new Error("Claude Code CLI timed out after 10 minutes."));
        if (signal === "SIGTERM") return reject(new Error("AI request cancelled."));
        const result = events.result;
        if (!result || result.isError) return reject(new Error([
          result?.message || "Claude Code could not complete the request.",
          `Exit code: ${code ?? "unknown"}${signal ? `; signal: ${signal}` : ""}`,
          ...(stderr.trim() ? ["Diagnostic output:", stderr.trim()] : []),
        ].join("\n")));
        try {
          resolve({ output: result.structuredOutput ?? parseClaudeJsonOutput(result.message), sessionId: result.sessionId });
        } catch (cause) {
          reject(new Error("Claude Code CLI did not return a valid JSON proposal.", { cause }));
        }
      });
      child.stdin.end(prompt);
    });
  }
}
