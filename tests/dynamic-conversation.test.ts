import assert from "node:assert/strict";
import test from "node:test";
import { LocalAiService } from "../src/features/ai/main/local-ai.js";
import { spotCheckDynamicVariants } from "../src/features/ai/main/dynamic-variant-spot-check.js";
import { dynamicConversationCommands, findDynamicConversationCommand } from "../src/features/ai/domain/conversation-commands.js";

test("random variant checks use one request and keep every sample's verdict", async () => {
  const service = new LocalAiService({});
  const variants = ["First draw", "Second draw", "Third draw"].map(text_en => ({
    question_no: 1, text_en, explanation: { en: "Stored solution" },
  }));
  let calls = 0;
  let verdicts = ["", "Two choices fit.", ""];
  Object.defineProperty(service, "cliProvider", { value: {
    async generate(request: { payload: { context: { sourceOnly: boolean; questions: unknown[] } } }) {
      calls++;
      assert.deepEqual(request.payload.context.questions, variants.map(({ question_no, text_en }) => ({ question_no, text_en })));
      assert.equal(request.payload.context.sourceOnly, true);
      return { output: { defects: verdicts }, model: "test" };
    },
  } });
  const defects = await spotCheckDynamicVariants({
    service, record: variants[0], quizSharedCode: "",
    context: { contestId: "test", quizId: "test", title: "Test" },
    validatePreview: async ({ sampleVariants }) => {
      assert.equal(sampleVariants, 3);
      return { status: "passed", diagnostics: [], variants };
    },
  });
  assert.equal(calls, 1);
  assert.deepEqual(defects, ["Random variant 2 (Second draw…): Two choices fit."]);
  verdicts = [""];
  await assert.rejects(service.checkQuestionAnswers({ questions: variants }));
});

test("dynamic AI exposes the supported commands", () => {
  assert.deepEqual(dynamicConversationCommands.map(command => command.name), [
    "/fix-static", "/verify-answer", "/fix-mismatch", "/match-static", "/update-explanation", "/generate", "/latex", "/refer",
  ]);
  for (const removed of [
    "/regenerate-from-static", "/use-reviewed-reference",
    "/match-static-content", "/dynamic-options", "/reset", "/verify", "/ok",
  ]) assert.equal(findDynamicConversationCommand(removed), undefined);
  assert.equal(findDynamicConversationCommand("/generate")?.regenerate, true);
});

test("dynamic conversation supports answers without requiring code changes", async () => {
  const service = new LocalAiService({});
  Object.defineProperty(service, "cliProvider", { value: {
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
  Object.defineProperty(service, "cliProvider", { value: {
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

test("dynamic conversation applies the shared static repair command without changing dynamic code", async () => {
  const command = findDynamicConversationCommand("/fix-static the answer and explanation disagree");
  assert.equal(command?.name, "/fix-static");
  assert.match(command?.instruction ?? "", /complete set patch at \/answer/);
  assert.match(command?.instruction ?? "", /even when the correct letter remains unchanged/);
  const service = new LocalAiService({});
  Object.defineProperty(service, "cliProvider", { value: {
    async generate(request: { systemPrompt: string; payload: { context: Record<string, unknown> } }) {
      assert.match(request.systemPrompt, /dynamicConversationInstruction as a mandatory command contract/);
      assert.equal(request.payload.context.dynamicConversationInstruction, command?.instruction);
      return { output: { reply: "Corrected the static answer and both explanations.", changes: [],
        staticQuestionChanges: [
          { path: "/answer/correct", operation: "set", valueJson: "\"C\"", reason: "C is the solved answer" },
          { path: "/explanation/en", operation: "set", valueJson: "\"English solution\"", reason: "Match answer C" },
          { path: "/explanation/vi", operation: "set", valueJson: "\"Lời giải tiếng Việt\"", reason: "Khớp đáp án C" },
        ] }, model: "test" };
    },
  } });
  const code = { paramsGeneratorTs: "() => ({})", originParamsTs: "{}",
    questionGeneratorTs: "() => ({})", explanationGeneratorTs: "() => ({})" };
  const result = await service.fixDynamicQuestion({
    originalQuestion: { question_no: 11 }, currentCode: code,
    currentSummary: { parameterizedValues: [], explanation: "", assumptions: [], warnings: [], confidence: 1 },
    context: { dynamicCodeConversation: true, dynamicConversationInstruction: command?.instruction },
    instructions: "/fix-static the answer and explanation disagree",
  });
  assert.deepEqual(result.changes, []);
  assert.deepEqual(result.staticQuestionChanges?.map(change => change.path), [
    "/answer/correct", "/explanation/en", "/explanation/vi",
  ]);
  assert.equal(code.questionGeneratorTs, "() => ({})");
});

test("reviewed reference command reuses calculations while preserving static output", () => {
  const command = findDynamicConversationCommand("/refer");
  assert.equal(command?.name, "/refer");
  assert.match(command?.instruction ?? "", /Reuse only its computational dynamic logic/);
  assert.match(command?.instruction ?? "", /Static question is the immutable source of truth for all rendered output/);
  assert.match(command?.instruction ?? "", /must reproduce the current Static question exactly/);
  assert.match(command?.instruction ?? "", /Do not copy the reference question's literal prompt, assets, choice presentation, answer key, or explanation prose/);
  assert.match(command?.instruction ?? "", /return empty changes and staticQuestionChanges arrays/);
});

test("update explanation command changes only the explanation generator", () => {
  const command = findDynamicConversationCommand("/fix-solution show the calculation more clearly");
  assert.equal(command?.name, "/update-explanation");
  assert.match(command?.instruction ?? "", /Edit only explanationGeneratorTs/);
  assert.match(command?.instruction ?? "", /questionGeneratorTs[\s\S]*already correct and immutable/);
  assert.match(command?.instruction ?? "", /Do not return changes for any other code field/);
  assert.match(command?.instruction ?? "", /Original parameters must reproduce its exact wording/);
});

test("latex command converts only reproducible dynamic notation", () => {
  const command = findDynamicConversationCommand("/latex replace the fraction image");
  assert.equal(command?.name, "/latex");
  assert.match(command?.instruction ?? "", /Edit only questionGeneratorTs and explanationGeneratorTs/);
  assert.match(command?.instruction ?? "", /semantic QB\.latex helpers/);
  assert.match(command?.instruction ?? "", /call render\(\) at the final text boundary/);
  assert.match(command?.instruction ?? "", /image contains solely mathematical notation/);
  assert.match(command?.instruction ?? "", /Preserve images containing diagrams/);
  assert.match(command?.instruction ?? "", /Keep paramsGeneratorTs and originParamsTs unchanged/);
  assert.match(command?.instruction ?? "", /Static question first through staticQuestionChanges/);
  assert.match(command?.instruction ?? "", /empty staticQuestionChanges array unless/);
});

test("latex command preserves explicitly requested static-first changes", async () => {
  const instructions = "/latex fix static first";
  const command = findDynamicConversationCommand(instructions);
  const service = new LocalAiService({});
  Object.defineProperty(service, "cliProvider", { value: {
    async generate(request: { payload: { context: Record<string, unknown> } }) {
      assert.equal(request.payload.context.dynamicConversationInstruction, command?.instruction);
      return { output: {
        reply: "Converted the Static formula first, then aligned the Dynamic generator.",
        changes: [{ field: "questionGeneratorTs", source: "() => ({ text_en: latex })", reason: "Render LaTeX" }],
        staticQuestionChanges: [{
          path: "/text/en", operation: "set", valueJson: '"Use $x^2$."', reason: "Replace raw formula text",
        }],
      }, model: "test" };
    },
  } });
  const result = await service.fixDynamicQuestion({
    originalQuestion: { question_no: 13 },
    currentCode: { paramsGeneratorTs: "() => ({})", originParamsTs: "{}",
      questionGeneratorTs: "() => ({})", explanationGeneratorTs: "() => ({})" },
    currentSummary: { parameterizedValues: [], explanation: "", assumptions: [], warnings: [], confidence: 1 },
    context: { dynamicCodeConversation: true, dynamicConversationInstruction: command?.instruction },
    instructions,
  });
  assert.deepEqual(result.changes.map(change => change.field), ["questionGeneratorTs"]);
  assert.deepEqual(result.staticQuestionChanges, [{
    path: "/text/en", operation: "set", value: "Use $x^2$.", reason: "Replace raw formula text",
  }]);
});

test("dynamic-only instructions cannot mutate the static question", async () => {
  const service = new LocalAiService({});
  Object.defineProperty(service, "cliProvider", { value: {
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
  Object.defineProperty(service, "cliProvider", { value: {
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
