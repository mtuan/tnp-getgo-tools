import assert from "node:assert/strict";
import test from "node:test";
import { completeAiImageDimensions, completeAiSiblingChoiceDimensions } from "../src/features/ai/domain/ai-image-dimensions.js";
import { applyAiAnswer } from "../src/features/quiz-editor/domain/apply-ai-answer.js";

test("partial image repair gives unchanged sibling choices their registered display geometry", () => {
  const dimensions = new Map(["A", "B", "C", "D", "E"].map(key => [`${key}.png`, [40.46, 40.46]]));
  const question = { answer: { type: "image_choice", choices: Object.fromEntries(["A", "B", "C", "D", "E"].map(key => [key, `asset:${key}.png`])), correct: "D" } };
  const result = { correctChoice: "D", correctValue: "", model: "test", explanation: { en: "Solution", vi: "Lời giải" },
    revision: { textEn: "Prompt", textVi: "Đề bài", unit: "", choices: ["A", "B"].map(key => ({ key, value: `asset:${key}.png?width=40&height=40&size=custom` })) } };
  const completed = completeAiSiblingChoiceDimensions(result, question, dimensions);
  const draft = applyAiAnswer(question, completed);
  for (const value of Object.values((draft.answer as typeof question.answer).choices)) {
    const query = new URLSearchParams(value.split("?")[1]);
    assert.equal(query.get("width"), "40"); assert.equal(query.get("height"), "40");
  }
  assert.equal(result.revision.choices.length, 2);
});

test("label metadata does not bypass geometry and inline Markdown is preserved", () => {
  const source = '![Drawing](asset:a.png?label=Drawing) and text';
  const output = completeAiImageDimensions(source, new Map([["a.png", [40.46, 40.46]]]));
  assert.equal(output, '![Drawing](asset:a.png?label=Drawing&width=40&height=40&size=custom) and text');
  const explicit = 'asset:a.png?width=80&height=80&size=custom';
  assert.equal(completeAiImageDimensions(explicit, new Map([["a.png", [40, 40]]])), explicit);
  assert.deepEqual(completeAiImageDimensions({ aiResponse: source }, new Map([["a.png", [40, 40]]])), { aiResponse: source });
});

test("new artwork uses its own source geometry while an existing image keeps its custom size", () => {
  const existing = "asset:smiley-old.png?width=189&height=199&size=custom";
  const proposed = "asset:smiley-new.png?width=189&height=199&size=custom";
  const dimensions = new Map([["smiley-old.png", [160, 170]], ["smiley-new.png", [188.64, 176.64]]]);
  const question = { question_no: 2, image_datas: [existing] };
  const result = {
    correctChoice: "", correctValue: "", model: "test", explanation: { en: "", vi: "" },
    imageRevision: { body: [proposed, existing], choices: {}, imageOnly: true },
  };
  assert.deepEqual(completeAiSiblingChoiceDimensions(result, question, dimensions).imageRevision?.body, [
    "asset:smiley-new.png?width=189&height=177&size=custom",
    existing,
  ]);
});
