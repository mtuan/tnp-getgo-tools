import assert from "node:assert/strict";
import test from "node:test";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { CodexCliAiProvider, CodexEventCollector } from "../src/features/ai/main/codex-cli-ai.js";

test("Codex events detect completed turns across split stdout chunks", () => {
  const events = new CodexEventCollector();
  assert.equal(events.push('{"type":"thread.started","thread_id":"thread-1"}\n{"type":"item.'), false);
  assert.equal(events.push('completed"}\n{"type":"turn.completed"}\n'), true);
  assert.equal(events.threadId, "thread-1");
});

test("Codex events ignore malformed diagnostic output", () => {
  const events = new CodexEventCollector();
  assert.equal(events.push('not-json\n{"type":"turn.completed"}\n'), true);
});

test("Codex events accept a final completion event without a newline", () => {
  const events = new CodexEventCollector();
  assert.equal(events.push('{"type":"turn.completed"}'), true);
});

test("Codex events do not accept schema-shaped intermediate messages as completion", () => {
  const events = new CodexEventCollector();
  const output = JSON.stringify({ paramsGeneratorTs: "() => ({})" });
  assert.equal(events.push(`${JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: output } })}\n`), false);
  assert.equal(events.push('{"type":"turn.completed"}\n'), true);
});

test("Codex events retain service errors emitted on stdout", () => {
  const events = new CodexEventCollector();
  assert.equal(events.push('{"type":"error","message":"You have hit your weekly limit"}\n'), false);
  assert.equal(events.errorMessage, "You have hit your weekly limit");
  assert.equal(events.push('{"type":"turn.failed","error":{"message":"Too many requests"}}\n'), false);
  assert.equal(events.errorMessage, "Too many requests");
});

test("dynamic conversation fixes start a focused read-only Codex request", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-focused-fix-"));
  const previousPath = process.env.PATH;
  try {
    await fs.writeFile(path.join(directory, "codex"), `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const prompt = fs.readFileSync(0, "utf8");
fs.writeFileSync(args[args.indexOf("--output-last-message") + 1], JSON.stringify({ args, prompt }));
`, { mode: 0o755 });
    process.env.PATH = directory + path.delimiter + previousPath;
    const response = await new CodexCliAiProvider(directory).generate({
      promptCacheKey: "getgo-qb-fix-test",
      systemPrompt: "Use QuizBuilder.",
      payload: { task: "fix", currentDate: "2026-12-03", administratorInstructions: "Keep the original order.",
        context: { dynamicCodeConversation: true, contestId: "topic", quizId: "quiz" } },
      outputSchema: { type: "object" },
    });
    const { args, prompt } = response.output as { args: string[]; prompt: string };
    assert.deepEqual(args.slice(0, 5), ["exec", "-c", 'model_reasoning_effort="low"', "--sandbox", "read-only"]);
    assert.match(prompt, /Make a focused edit/);
    assert.match(prompt, /Keep the original order/);
    assert.match(prompt, /interactive edit explicitly requested by a human reviewer/);
    assert.match(prompt, /\$getgo-convert-static-quiz/);
    assert.match(prompt, /verified model/);
    assert.match(prompt, /required output schema/);
    assert.doesNotMatch(prompt, /quiz-scoped dynamic-question authoring session/);
  } finally {
    if (previousPath === undefined) delete process.env.PATH;
    else process.env.PATH = previousPath;
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("keyed dynamic conversations resume one Codex session with the skill inlined only at the start", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-keyed-session-"));
  const previousPath = process.env.PATH;
  try {
    await fs.mkdir(path.join(directory, ".codex/skills/getgo-convert-static-quiz/references"), { recursive: true });
    await fs.writeFile(path.join(directory, ".codex/skills/getgo-convert-static-quiz/SKILL.md"), "SKILL BODY");
    await fs.writeFile(path.join(directory, ".codex/skills/getgo-convert-static-quiz/references/code-map.md"), "CODE MAP");
    await fs.writeFile(path.join(directory, "codex"), `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const prompt = fs.readFileSync(0, "utf8");
fs.writeFileSync(args[args.indexOf("--output-last-message") + 1], JSON.stringify({ args, prompt }));
process.stdout.write(JSON.stringify({ type: "thread.started", thread_id: "thread-keyed" }) + "\\n");
`, { mode: 0o755 });
    process.env.PATH = directory + path.delimiter + previousPath;
    const provider = new CodexCliAiProvider(directory);
    const request = (questionId: string) => ({
      promptCacheKey: "getgo-qb-chat-v1",
      systemPrompt: "Respond naturally.",
      payload: { task: "chat", question: { id: questionId },
        context: { dynamicCodeConversation: true, contestId: "topic", quizId: "quiz", inlineConversionSkill: true, sessionKey: "verify:topic/quiz:0" } },
      outputSchema: { type: "object" },
    });
    const first = (await provider.generate(request("q1"))).output as { args: string[]; prompt: string };
    assert.equal(first.args[0], "exec");
    assert.notEqual(first.args[1], "resume");
    assert.match(first.prompt, /SKILL BODY/);
    assert.match(first.prompt, /CODE MAP/);
    assert.match(first.prompt, /"q1"/);
    const second = (await provider.generate(request("q2"))).output as { args: string[]; prompt: string };
    assert.deepEqual(second.args.slice(0, 5), ["exec", "resume", "thread-keyed", "-c", 'approval_policy="never"']);
    assert.doesNotMatch(second.prompt, /SKILL BODY/);
    assert.match(second.prompt, /do not read them again/);
    assert.match(second.prompt, /Respond naturally/);
    assert.match(second.prompt, /"q2"/);
  } finally {
    if (previousPath === undefined) delete process.env.PATH;
    else process.env.PATH = previousPath;
    await fs.rm(directory, { recursive: true, force: true });
  }
});
