import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { aiSkillModulesFor, aiSkillText, withAiSkill } from "../src/features/ai/main/ai-skill.js";
import { prepareCliAiPrompts } from "../src/features/ai/main/cli-ai-prompts.js";

async function workspaceWithSkill() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-ai-skill-"));
  const skill = path.join(directory, ".codex/skills/getgo-ai");
  await fs.mkdir(path.join(skill, "references"), { recursive: true });
  await fs.writeFile(path.join(skill, "SKILL.md"), "CORE RULES");
  for (const file of ["import", "source-content", "solve", "answer-check", "explanation-figures", "normalize", "dynamic", "code-map"])
    await fs.writeFile(path.join(skill, "references", `${file}.md`), `${file.toUpperCase()} MODULE`);
  return directory;
}

test("each AI request gets the module for its task", () => {
  assert.deepEqual(aiSkillModulesFor("getgo-pdf-reimport-v3"), ["import"]);
  assert.deepEqual(aiSkillModulesFor("getgo-pdf-reimport-image-fix"), ["import"]);
  assert.deepEqual(aiSkillModulesFor("getgo-pdf-scan-missing-regions"), ["import"]);
  assert.deepEqual(aiSkillModulesFor("getgo-detect-contexts"), ["import"]);
  assert.deepEqual(aiSkillModulesFor("getgo-static-revision-image-v1"), ["import"]);
  assert.deepEqual(aiSkillModulesFor("getgo-pdf-solve-translate"), ["solve"]);
  assert.deepEqual(aiSkillModulesFor("getgo-static-answer-verify-v1"), ["solve"]);
  assert.deepEqual(aiSkillModulesFor("getgo-static-revision-v1"), ["solve", "import"]);
  assert.deepEqual(aiSkillModulesFor("getgo-static-answer-v1"), ["solve", "import"]);
  assert.deepEqual(aiSkillModulesFor("getgo-static-answer-v1", { questionDataOnly: true }), ["solve"]);
  assert.deepEqual(aiSkillModulesFor("getgo-answer-check-v1"), ["answer-check"]);
  assert.deepEqual(aiSkillModulesFor("getgo-check-question-answers-v1"), ["solve"]);
  assert.deepEqual(aiSkillModulesFor("getgo-format-static-table-v1"), ["normalize"]);
  assert.deepEqual(aiSkillModulesFor("getgo-qb-chat-v1"), ["solve", "dynamic"]);
  assert.deepEqual(aiSkillModulesFor("getgo-qb-fix-v3-preserve-origin"), ["dynamic"]);
  assert.deepEqual(aiSkillModulesFor("getgo-qb-v3-batch"), ["dynamic"]);
  assert.deepEqual(aiSkillModulesFor("getgo-cli-json-task"), []);
});

test("the rules are the core plus the task's module, and absent without the skill", async () => {
  const directory = await workspaceWithSkill();
  try {
    const text = await aiSkillText(directory, ["import"]) ?? "";
    assert.match(text, /CORE RULES/);
    assert.match(text, /IMPORT MODULE/);
    assert.doesNotMatch(text, /DYNAMIC MODULE/);
    assert.match(text, /Do not read these files again/);
    const { prompt, included } = await withAiSkill("$getgo-pdf-quiz-import\nTranscribe.", directory, "getgo-pdf-reimport-v3");
    assert.equal(included, true);
    assert.doesNotMatch(prompt, /\$getgo-/);
    assert.match(prompt, /Transcribe\./);
    assert.equal(await aiSkillText(path.join(directory, "missing"), ["solve"]), undefined);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("CLI prompts include the rules for every task and drop old skill references", async () => {
  const directory = await workspaceWithSkill();
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-ai-skill-tmp-"));
  try {
    const request = (promptCacheKey: string, context: Record<string, unknown> = {}) => ({
      promptCacheKey, systemPrompt: "TASK CONTRACT", outputSchema: { type: "object" },
      payload: { task: "test", currentDate: "2026-12-18", administratorInstructions: "", context },
    });
    const dynamic = await prepareCliAiPrompts(request("getgo-qb-fix-test", { dynamicCodeConversation: true }), temporary, directory);
    assert.match(dynamic.taskPrompt, /CORE RULES[\s\S]*DYNAMIC MODULE[\s\S]*CODE-MAP MODULE[\s\S]*TASK CONTRACT/);
    assert.doesNotMatch(dynamic.taskPrompt, /\$getgo-/);
    const source = await prepareCliAiPrompts(request("getgo-pdf-reimport-v3", { sourceOnly: true }), temporary, directory);
    assert.match(source.taskPrompt, /CORE RULES[\s\S]*IMPORT MODULE[\s\S]*TASK CONTRACT/);
    const solve = await prepareCliAiPrompts(request("getgo-static-answer-v1", { questionDataOnly: true }), temporary, directory);
    assert.match(solve.taskPrompt, /CORE RULES[\s\S]*SOLVE MODULE/);
    assert.doesNotMatch(solve.taskPrompt, /DYNAMIC MODULE|IMPORT MODULE/);
    const revision = await prepareCliAiPrompts(request("getgo-static-revision-v1"), temporary, directory);
    assert.match(revision.taskPrompt, /SOLVE MODULE[\s\S]*IMPORT MODULE/);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
    await fs.rm(temporary, { recursive: true, force: true });
  }
});

test("the repository's GetGo AI skill has every module file", async () => {
  const text = await aiSkillText(process.cwd(), ["import", "solve", "normalize", "dynamic"]);
  assert.ok(text, "Missing .codex/skills/getgo-ai/SKILL.md");
  for (const heading of ["## Explanations", "# Import papers and extract images", "# Solve, verify, revise and translate", "# Normalize text", "# Dynamic questions (QuizBuilder)"])
    assert.ok(text.includes(heading), `Missing ${heading}`);
});
