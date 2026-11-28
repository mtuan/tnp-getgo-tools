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

test("Command temporarily changes fix mode to regeneration", () => {
  assert.equal(shouldRegenerateDynamicQuestion("fix", "Fix the code", false), false);
  assert.equal(shouldRegenerateDynamicQuestion("fix", "Fix the code", true), true);
  assert.equal(shouldRegenerateDynamicQuestion("generate", "", true), false);
});

test("regeneration does not require fix instructions", () => {
  assert.equal(requiresDynamicFixInstructions("fix", "", false), true);
  assert.equal(requiresDynamicFixInstructions("fix", "", true), false);
  assert.equal(requiresDynamicFixInstructions("fix", "Repair choices", false), false);
});
