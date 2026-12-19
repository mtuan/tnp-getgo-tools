import assert from "node:assert/strict";
import test from "node:test";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { CliAiProviderRouter, resetCliProviderAvailability, type CliAiProvider, type CliAiProviderEvent } from "../src/features/ai/main/cli-ai-provider.js";
import { ClaudeCodeCliAiProvider } from "../src/features/ai/main/claude-code-cli-ai.js";
import { ClaudeEventCollector, parseClaudeJsonOutput } from "../src/features/ai/main/claude-code-events.js";
import { prepareCliAiPrompts } from "../src/features/ai/main/cli-ai-prompts.js";
import { verifyStaticAnswerCommand } from "../src/features/ai/domain/conversation-commands.js";
import { aiCliProvidersLabel, isAiCliModel } from "../src/shared/domain/ai-cli-provider.js";

const request = { promptCacheKey: "getgo-test", systemPrompt: "Test.", payload: {}, outputSchema: { type: "object" } };

function fakeProvider(name: string, failure?: string, calls: string[] = []): CliAiProvider {
  return {
    cancel() {},
    async generate() {
      calls.push(name);
      if (failure) throw new Error(failure);
      return { output: { name }, model: name };
    },
  };
}

test("Auto switches to Claude Code when Codex is out of service", async () => {
  resetCliProviderAvailability();
  const calls: string[] = [];
  const events: CliAiProviderEvent[] = [];
  const activity: string[] = [];
  const router = new CliAiProviderRouter("/tmp", {
    preference: () => "auto",
    isInstalled: async () => true,
    onProvider: event => events.push(event),
    providers: { codex: fakeProvider("codex", "You've hit your usage limit.", calls), "claude-code": fakeProvider("claude", undefined, calls) },
  });
  const response = await router.generate(request, message => activity.push(message));
  assert.deepEqual(response.output, { name: "claude" });
  assert.deepEqual(calls, ["codex", "claude"]);
  assert.deepEqual(events.map(event => [event.provider, event.switchedFrom]), [["codex", undefined], ["claude-code", "codex"]]);
  assert.match(activity.join("\n"), /Codex is unavailable .* Switching to Claude Code/);
  calls.length = 0;
  await router.generate(request);
  assert.deepEqual(calls, ["claude"], "a provider that just ran out of service is tried last");
});

test("Auto does not switch providers for ordinary content errors", async () => {
  resetCliProviderAvailability();
  const calls: string[] = [];
  const router = new CliAiProviderRouter("/tmp", {
    preference: () => "auto",
    isInstalled: async () => true,
    providers: { codex: fakeProvider("codex", "Codex CLI did not return a dynamic-question proposal.", calls), "claude-code": fakeProvider("claude", undefined, calls) },
  });
  await assert.rejects(router.generate(request), /did not return/);
  assert.deepEqual(calls, ["codex"]);
});

test("Auto starts with an installed provider", async () => {
  resetCliProviderAvailability();
  const calls: string[] = [];
  const router = new CliAiProviderRouter("/tmp", {
    preference: () => "auto",
    isInstalled: async provider => provider === "claude-code",
    providers: { codex: fakeProvider("codex", undefined, calls), "claude-code": fakeProvider("claude", undefined, calls) },
  });
  await router.generate(request);
  assert.deepEqual(calls, ["claude"]);
});

test("Auto reports both providers when both are out of service", async () => {
  resetCliProviderAvailability();
  const router = new CliAiProviderRouter("/tmp", {
    preference: () => "auto",
    isInstalled: async provider => provider === "claude-code",
    providers: { codex: fakeProvider("codex", "Codex CLI could not start: spawn codex ENOENT"), "claude-code": fakeProvider("claude", "API Error: 401 · Please run /login") },
  });
  await assert.rejects(router.generate(request), (error: Error) =>
    /No AI provider is available/.test(error.message) && /Claude Code: API Error: 401/.test(error.message) && /Codex: Codex CLI could not start/.test(error.message));
});

test("a fixed provider preference never switches", async () => {
  resetCliProviderAvailability();
  const calls: string[] = [];
  const router = new CliAiProviderRouter("/tmp", {
    preference: async () => "codex",
    providers: { codex: fakeProvider("codex", "Codex CLI could not start: spawn codex ENOENT", calls), "claude-code": fakeProvider("claude", undefined, calls) },
  });
  await assert.rejects(router.generate(request), /could not start/);
  assert.deepEqual(calls, ["codex"]);
});

test("Claude events keep the final result and report tool activity", () => {
  const activity: string[] = [];
  const events = new ClaudeEventCollector(message => activity.push(message));
  events.push('{"type":"system","subtype":"init","session_id":"s1"}\n{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Read"}]}}\n{"type":"res');
  events.push('ult","subtype":"success","is_error":false,"result":"{\\"ok\\":true}","session_id":"s1"}');
  events.flush();
  assert.equal(events.result?.isError, false);
  assert.equal(events.result?.sessionId, "s1");
  assert.deepEqual(parseClaudeJsonOutput(events.result!.message), { ok: true });
  assert.match(activity.join("\n"), /used the Read tool/);
});

test("Claude JSON parsing tolerates fences and lead-in text", () => {
  assert.deepEqual(parseClaudeJsonOutput('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseClaudeJsonOutput('Here it is: {"a":{"b":2}}'), { a: { b: 2 } });
  assert.throws(() => parseClaudeJsonOutput("no json"));
});

test("provider labels and models", () => {
  assert.equal(aiCliProvidersLabel(["codex", "claude-code", "codex"]), "Codex → Claude Code");
  assert.equal(aiCliProvidersLabel([]), undefined);
  assert.equal(isAiCliModel("claude-code-cli"), true);
  assert.equal(isAiCliModel("codex-cli"), true);
  assert.equal(isAiCliModel("gpt"), false);
});

test("Claude Code runs read-only, reads Codex skills, and returns structured output", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-claude-cli-"));
  const previousPath = process.env.PATH;
  try {
    await fs.mkdir(path.join(directory, ".codex/skills/getgo-convert-static-quiz"), { recursive: true });
    await fs.writeFile(path.join(directory, ".codex/skills/getgo-convert-static-quiz/SKILL.md"), "# Skill");
    await fs.writeFile(path.join(directory, "claude"), `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
if (args[0] === "--help") { process.stdout.write("--json-schema <schema>"); process.exit(0); }
const prompt = fs.readFileSync(0, "utf8");
process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "", session_id: "s", structured_output: { args, prompt } }) + "\\n");
`, { mode: 0o755 });
    process.env.PATH = directory + path.delimiter + previousPath;
    const provider = new ClaudeCodeCliAiProvider(directory);
    const response = await provider.generate({
      promptCacheKey: "getgo-qb-fix-test", systemPrompt: "Use QuizBuilder.",
      payload: { task: "fix", context: { dynamicCodeConversation: true } }, outputSchema: { type: "object" },
    });
    const { args, prompt } = response.output as { args: string[]; prompt: string };
    assert.equal(response.model, "claude-code-cli");
    assert.ok(args.includes("--json-schema"));
    assert.deepEqual(args.slice(args.indexOf("--disallowedTools") + 1, args.indexOf("--disallowedTools") + 5), ["Edit", "Write", "NotebookEdit", "Bash"]);
    assert.doesNotMatch(prompt, /\$getgo-convert-static-quiz/);
    assert.match(prompt, /getgo-convert-static-quiz\/SKILL\.md/);
    assert.match(prompt, /Final answer format/);

    const runQuizTurn = async (sessionKey: string) => {
      const response = await provider.generate({
        promptCacheKey: "getgo-qb-chat-v1", systemPrompt: "Use QuizBuilder.",
        payload: { task: "fix", currentDate: "2026-12-18", administratorInstructions: "",
          context: { dynamicCodeConversation: true, sessionKey } },
        outputSchema: { type: "object" },
      });
      return response.output as { args: string[]; prompt: string };
    };
    const first = await runQuizTurn("quiz-a:0");
    assert.ok(!first.args.includes("--resume"));
    const next = await runQuizTurn("quiz-a:0");
    assert.equal(next.args[next.args.indexOf("--resume") + 1], "s");
    assert.match(next.prompt, /Continue this session/);
    for (let turn = 3; turn <= 6; turn++) assert.ok((await runQuizTurn("quiz-a:0")).args.includes("--resume"));
    assert.ok(!(await runQuizTurn("quiz-a:0")).args.includes("--resume"));
    assert.ok(!(await runQuizTurn("quiz-a:1")).args.includes("--resume"));
  } finally {
    process.env.PATH = previousPath;
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("provider failures are explained in plain words", async () => {
  const { classifyAiProviderFailure } = await import("../src/shared/domain/ai-provider-failure.js");
  assert.deepEqual(classifyAiProviderFailure("Codex: You've hit your usage limit. Upgrade to Pro or try again at 12:45 PM.\nExit code: 1"),
    [{ kind: "usage-limit", provider: "codex", resetsAt: "12:45 PM" }]);
  assert.deepEqual(classifyAiProviderFailure("No AI provider is available.\nClaude Code: Failed to authenticate: OAuth session expired\nCodex: Codex CLI could not start: spawn codex ENOENT"),
    [{ kind: "signed-out", provider: "claude-code" }, { kind: "not-installed", provider: "codex" }]);
  assert.deepEqual(classifyAiProviderFailure("Local AI is not configured. Set GETGO_AI_OPENAI_API_KEY."), [{ kind: "not-configured", provider: undefined }]);
  assert.equal(classifyAiProviderFailure("The answer is 429 apples."), undefined);
  assert.equal(classifyAiProviderFailure("Generated dynamic question failed source validation."), undefined);
});

test("usage limit reset times are read from provider messages", async () => {
  const { usageLimitResetMs } = await import("../src/features/ai/main/ai-provider-limits.js");
  const now = new Date(2026, 11, 10, 12, 40).getTime();
  assert.equal(usageLimitResetMs("Codex: You've hit your usage limit. try again at 12:45 PM.", now), new Date(2026, 11, 10, 12, 45).getTime());
  assert.equal(usageLimitResetMs("Claude Code: limit reached|1796881501", now), 1796881501000);
  assert.equal(usageLimitResetMs("5-hour limit reached · resets 3pm", now), new Date(2026, 11, 10, 15, 0).getTime());
  assert.equal(usageLimitResetMs("usage limit, try again at 9:00 AM", now), new Date(2026, 11, 11, 9, 0).getTime());
  assert.equal(usageLimitResetMs("usage limit, try again in 2 hours", now), now + 2 * 3_600_000);
  assert.equal(usageLimitResetMs("usage limit", now), undefined);
});

test("a full Codex limit window is found in its session logs", async () => {
  const { codexUsageLimitResetMs } = await import("../src/features/ai/main/ai-provider-limits.js");
  const home = await fs.mkdtemp(path.join(os.tmpdir(), "codex-home-"));
  const now = new Date(2026, 11, 10, 12, 40).getTime();
  const dir = path.join(home, ".codex", "sessions", "2026", "12", "10");
  await fs.mkdir(dir, { recursive: true });
  const line = (used: number) => JSON.stringify({ payload: { type: "token_count", rate_limits: { limit_id: "codex",
    primary: { used_percent: used, window_minutes: 300, resets_at: Math.floor(now / 1000) + 300 }, secondary: null } } });
  await fs.writeFile(path.join(dir, "rollout-a.jsonl"), `${line(100)}\n`);
  assert.equal(await codexUsageLimitResetMs(now, home), (Math.floor(now / 1000) + 300) * 1000);
  await fs.writeFile(path.join(dir, "rollout-a.jsonl"), `${line(100)}\n${line(40)}\n`);
  assert.equal(await codexUsageLimitResetMs(now, home), undefined);
});

test("the source asset registry tolerates an agent's wrapped format", async () => {
  const { normalizeSourceAssetRegistry } = await import("../src/features/topics/main/source-asset-registry.js");
  const entries = normalizeSourceAssetRegistry({ assets: [{ asset: "assets/page-004-figure-a.png", sourceElementId: "p4-a", page: 4 }, { note: "no asset" }] });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].id, "page-004-figure-a");
  assert.deepEqual(entries[0].sourceElementIds, ["p4-a"]);
  assert.deepEqual(normalizeSourceAssetRegistry("broken"), []);
});

test("question-only static answers skip the PDF-import skill and stay read-only", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-question-only-"));
  try {
    const { taskPrompt } = await prepareCliAiPrompts({
      promptCacheKey: "getgo-static-answer-v1",
      systemPrompt: "Solve.",
      payload: { context: { conversationMode: false, questionDataOnly: true } },
      outputSchema: {},
    } as never, directory);
    assert.doesNotMatch(taskPrompt, /getgo-pdf-quiz-import/);
    assert.match(taskPrompt, /Use only the question data/);
    assert.doesNotMatch(taskPrompt, /"conversationMode":true/);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("/verify-answer uses only the question data", () => {
  assert.equal(verifyStaticAnswerCommand.questionDataOnly, true);
  assert.match(verifyStaticAnswerCommand.instruction, /Do not open the source PDF/);
});
