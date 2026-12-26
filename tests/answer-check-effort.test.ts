import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { ClaudeCodeCliAiProvider } from "../src/features/ai/main/claude-code-cli-ai.js";
import { CodexCliAiProvider } from "../src/features/ai/main/codex-cli-ai.js";

/** Stand-in CLIs that report the arguments they were started with. */
async function fakeClis(t: TestContext, help: string) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-effort-"));
  const previousPath = process.env.PATH;
  t.after(async () => { process.env.PATH = previousPath; await fs.rm(directory, { recursive: true, force: true }); });
  const start = `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
if (args.includes("--help")) { process.stdout.write(${JSON.stringify(help)}); process.exit(0); }
fs.readFileSync(0, "utf8");
`;
  await fs.writeFile(path.join(directory, "codex"), `${start}fs.writeFileSync(args[args.indexOf("--output-last-message") + 1], JSON.stringify({ args }));\n`, { mode: 0o755 });
  await fs.writeFile(path.join(directory, "claude"), `${start}process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "", session_id: "s", structured_output: { args } }) + "\\n");\n`, { mode: 0o755 });
  process.env.PATH = directory + path.delimiter + previousPath;
  return async (provider: "codex" | "claude", promptCacheKey: string, context: Record<string, unknown> = {}, administratorInstructions = "") => {
    const cli = provider === "codex" ? new CodexCliAiProvider(directory) : new ClaudeCodeCliAiProvider(directory);
    const response = await cli.generate({ promptCacheKey, systemPrompt: "Solve.",
      payload: { task: "answer-static-question", currentDate: "2026-12-24", administratorInstructions, context: { sourceOnly: true, ...context } }, outputSchema: { type: "object" } });
    return (response.output as { args: string[] }).args.join(" ");
  };
}

test("answer checks and the chat run at the person's own CLI default effort", async t => {
  const run = await fakeClis(t, "--effort <LEVEL> --json-schema <schema>");
  for (const provider of ["codex", "claude"] as const) {
    assert.doesNotMatch(await run(provider, "getgo-answer-check-v1"), /effort/);
    assert.doesNotMatch(await run(provider, "getgo-static-revision-v1", { conversation: [] }, "fix the explanation"), /effort/);
  }
});
