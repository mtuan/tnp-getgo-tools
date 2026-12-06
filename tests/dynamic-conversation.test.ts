import assert from "node:assert/strict";
import test from "node:test";
import { LocalAiService } from "../src/features/ai/main/local-ai.js";

test("dynamic conversation supports answers without requiring code changes", async () => {
  const service = new LocalAiService({});
  Object.defineProperty(service, "codexProvider", { value: {
    async generate(request: { promptCacheKey: string; systemPrompt: string; outputSchema: { properties: { changes: { minItems?: number } } } }) {
      assert.equal(request.promptCacheKey, "getgo-qb-chat-v1");
      assert.match(request.systemPrompt, /empty changes and staticQuestionChanges arrays/);
      assert.equal(request.outputSchema.properties.changes.minItems, undefined);
      return { output: { reply: "The common total cancels, leaving 13 − 4 = 9.", changes: [], staticQuestionChanges: [] }, model: "test" };
    },
  } });
  const code = { paramsGeneratorTs: "() => ({})", originParamsTs: "{}",
    questionGeneratorTs: "() => ({})", explanationGeneratorTs: "() => ({})" };
  const result = await service.fixDynamicQuestion({
    originalQuestion: { question_no: 17 }, currentCode: code,
    currentSummary: { parameterizedValues: [], explanation: "", assumptions: [], warnings: [], confidence: 1 },
    context: { dynamicCodeConversation: true }, instructions: "why the answer is always 9?",
  });
  assert.deepEqual(result.changes, []);
  assert.match(result.explanation, /total cancels/);
  assert.equal(code.paramsGeneratorTs, "() => ({})");
});

test("dynamic conversation resolves a broad static-answer correction instruction", async () => {
  const service = new LocalAiService({});
  Object.defineProperty(service, "codexProvider", { value: {
    async generate(request: { systemPrompt: string; payload: { administratorInstructions: string } }) {
      assert.match(request.systemPrompt, /without asking the user for a field path, choice label, or value/);
      assert.match(request.systemPrompt, /static changes only/);
      assert.equal(request.payload.administratorInstructions, "Fix the static question with the correct answer.");
      return { output: { reply: "Changed the static correct choice to D; dynamic code was already correct.", changes: [],
        staticQuestionChanges: [{ path: "/answer/correct", operation: "set", valueJson: "\"D\"", reason: "12 is choice D" }] }, model: "test" };
    },
  } });
  const result = await service.fixDynamicQuestion({
    originalQuestion: { question_no: 17 }, currentCode: { paramsGeneratorTs: "() => ({})", originParamsTs: "{}",
      questionGeneratorTs: "() => ({})", explanationGeneratorTs: "() => ({})" },
    currentSummary: { parameterizedValues: [], explanation: "", assumptions: [], warnings: [], confidence: 1 },
    context: { dynamicCodeConversation: true },
    instructions: "Fix the static question with the correct answer.",
  });
  assert.deepEqual(result.changes, []);
  assert.deepEqual(result.staticQuestionChanges, [
    { path: "/answer/correct", operation: "set", value: "D", reason: "12 is choice D" },
  ]);
});

test("dynamic-only instructions cannot mutate the static question", async () => {
  const service = new LocalAiService({});
  Object.defineProperty(service, "codexProvider", { value: {
    async generate() {
      return { output: { reply: "Fixed the dynamic choices.", changes: [{
        field: "questionGeneratorTs", source: "() => ({})", reason: "Fix generated choices",
      }], staticQuestionChanges: [{
        path: "/answer/choices", operation: "set", valueJson: "{\"A\":\"wrong\"}", reason: "Unrequested static rewrite",
      }] }, model: "test" };
    },
  } });
  const result = await service.fixDynamicQuestion({
    originalQuestion: { question_no: 17 }, currentCode: { paramsGeneratorTs: "() => ({})", originParamsTs: "{}",
      questionGeneratorTs: "() => ({})", explanationGeneratorTs: "() => ({})" },
    currentSummary: { parameterizedValues: [], explanation: "", assumptions: [], warnings: [], confidence: 1 },
    context: { dynamicCodeConversation: true }, instructions: "Fix the dynamic code choices.",
  });
  assert.equal(result.changes.length, 1);
  assert.deepEqual(result.staticQuestionChanges, []);
});

test("rejects a false applied-change claim with no structured edits", async () => {
  const service = new LocalAiService({});
  Object.defineProperty(service, "codexProvider", { value: {
    async generate(request: { systemPrompt: string }) {
      assert.match(request.systemPrompt, /Never claim that anything was updated/);
      return { output: {
        reply: "Updated the static answer to C and corrected both explanations.",
        changes: [],
        staticQuestionChanges: [],
      }, model: "test" };
    },
  } });
  await assert.rejects(() => service.fixDynamicQuestion({
    originalQuestion: { question_no: 14 },
    currentCode: { paramsGeneratorTs: "() => ({})", originParamsTs: "{}",
      questionGeneratorTs: "() => ({})", explanationGeneratorTs: "() => ({})" },
    currentSummary: { parameterizedValues: [], explanation: "", assumptions: [], warnings: [], confidence: 1 },
    context: { dynamicCodeConversation: true },
    instructions: "Fix the static answer and explanation.",
  }), /claimed that changes were applied but returned no structured edits/);
});
