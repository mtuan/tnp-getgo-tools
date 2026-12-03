import assert from "node:assert/strict";
import test from "node:test";
import {
  requiresDynamicFixInstructions,
  requestsDynamicRegeneration,
  shouldRegenerateDynamicQuestion,
} from "../src/features/quiz-editor/domain/dynamic-ai-intent";

test("recognizes explicit regeneration instructions", () => {
  assert.equal(requestsDynamicRegeneration("Regenerate this question"), true);
  assert.equal(requestsDynamicRegeneration("Tạo lại câu hỏi này"), true);
  assert.equal(requestsDynamicRegeneration("Fix the answer choices"), false);
});

test("only explicit regeneration instructions change fix mode", () => {
  assert.equal(shouldRegenerateDynamicQuestion("fix", "Fix the code"), false);
  assert.equal(shouldRegenerateDynamicQuestion("fix", "Regenerate this question"), true);
  assert.equal(shouldRegenerateDynamicQuestion("generate", "Regenerate this question"), false);
});

test("regeneration does not require fix instructions", () => {
  assert.equal(requiresDynamicFixInstructions("fix", "", false), true);
  assert.equal(requiresDynamicFixInstructions("fix", "", true), false);
  assert.equal(requiresDynamicFixInstructions("fix", "Repair choices", false), false);
});
