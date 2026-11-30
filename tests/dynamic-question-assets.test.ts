import assert from "node:assert/strict";
import test from "node:test";
import {
  addDynamicQuestionAssetReferences,
  removeDynamicQuestionAssetReference,
  replaceDynamicQuestionAssetReference,
} from "../src/features/quiz-editor/domain/dynamic-question-assets.js";

test("replaces the clicked asset reference in every dynamic code field", () => {
  const current = "asset:question-9-old.png?width=100&height=80";
  const next = "asset:question-9-new.png";
  const result = replaceDynamicQuestionAssetReference({
    question_no: 9,
    text_en: "Question",
    answer: { type: "input", correct: "1" },
    authoringMode: "advanced-dynamic",
    advancedDynamic: {
      paramsGeneratorTs: `() => ({ image: "${current}" })`,
      questionGeneratorTs: `({ image }) => ({ image_datas: [image], answer: QB.answer.input(1) })`,
      explanationGeneratorTs: `() => ({ en: "${current}" })`,
      originParamsTs: `{ image: "${current}" }`,
    },
  } as never, current, next);

  assert.equal(result.replacements, 3);
  assert.equal(JSON.stringify(result.record).includes(current), false);
  assert.equal(JSON.stringify(result.record).split(next).length - 1, 3);
});

test("keeps the record unchanged when the clicked asset is not in code", () => {
  const record = {
    question_no: 9,
    text_en: "Question",
    answer: { type: "input", correct: "1" },
  } as never;
  const result = replaceDynamicQuestionAssetReference(
    record,
    "asset:missing.png",
    "asset:replacement.png",
  );
  assert.equal(result.replacements, 0);
  assert.equal(result.record, record);
});

test("matches the clicked rendered asset by identity when query metadata differs", () => {
  const result = replaceDynamicQuestionAssetReference({
    question_no: 9,
    text_en: "Question",
    answer: { type: "input", correct: "1" },
    authoringMode: "advanced-dynamic",
    advancedDynamic: {
      paramsGeneratorTs: "() => ({})",
      questionGeneratorTs: "() => ({ image_datas: ['asset:question-9.png?width=114&height=195'] })",
      explanationGeneratorTs: "() => ({})",
      originParamsTs: "{}",
    },
  } as never, "asset:question-9.png?width=228&height=390", "asset:replacement.png");

  assert.equal(result.replacements, 1);
  assert.match(
    result.record.advancedDynamic!.questionGeneratorTs,
    /image_datas: \['asset:replacement\.png'\]/,
  );
});

test("removes the selected literal from dynamic question image data", () => {
  const result = removeDynamicQuestionAssetReference({
    question_no: 21,
    authoringMode: "advanced-dynamic",
    advancedDynamic: {
      paramsGeneratorTs: "() => ({})",
      questionGeneratorTs: "() => ({ image_datas: ['asset:first.png', 'asset:second.png'], answer: QB.answer.input(1) })",
      explanationGeneratorTs: "() => ({})",
      originParamsTs: "{}",
    },
  } as never, "asset:first.png?width=100");

  assert.equal(result.removals, 1);
  assert.doesNotMatch(result.record.advancedDynamic!.questionGeneratorTs, /asset:first/);
  assert.match(result.record.advancedDynamic!.questionGeneratorTs, /image_datas: \[\s*'asset:second\.png'\s*\]/);
});

test("removes the image property when its selected image is the only item", () => {
  const result = removeDynamicQuestionAssetReference({
    question_no: 21,
    authoringMode: "advanced-dynamic",
    advancedDynamic: {
      paramsGeneratorTs: "() => ({})",
      questionGeneratorTs: "() => ({ image_datas: ['asset:only.png'], answer: QB.answer.input(1) })",
      explanationGeneratorTs: "() => ({})",
      originParamsTs: "{}",
    },
  } as never, "asset:only.png");

  assert.equal(result.removals, 1);
  assert.doesNotMatch(result.record.advancedDynamic!.questionGeneratorTs, /image_datas|asset:only/);
  assert.match(result.record.advancedDynamic!.questionGeneratorTs, /answer: QB\.answer\.input/);
});

test("adds selected assets to a question without image data", () => {
  const result = addDynamicQuestionAssetReferences({
    question_no: 15,
    text_en: "Question",
    answer: { type: "input", correct: "1" },
    authoringMode: "advanced-dynamic",
    advancedDynamic: {
      paramsGeneratorTs: "() => ({})",
      questionGeneratorTs: `() => ({
  text_en: 'Question',
  answer: QB.answer.input(1),
})`,
      explanationGeneratorTs: "() => ({})",
      originParamsTs: "{}",
    },
  } as never, ["asset:first.png", "asset:second.png"]);

  assert.equal(result.additions, 2);
  assert.match(
    result.record.advancedDynamic!.questionGeneratorTs,
    /image_datas: \["asset:first\.png", "asset:second\.png"\]/,
  );
});

test("adds selected assets before a shorthand answer property", () => {
  const result = addDynamicQuestionAssetReferences({
    question_no: 15,
    text_en: "Question",
    answer: { type: "input", correct: "1" },
    authoringMode: "advanced-dynamic",
    advancedDynamic: {
      paramsGeneratorTs: "() => ({ answer: QB.answer.input(1) })",
      questionGeneratorTs: `({ answer }) => {
  return {
    question_no: 15,
    text_en: 'Question',
    answer,
  }
}`,
      explanationGeneratorTs: "() => ({})",
      originParamsTs: "{}",
    },
  } as never, ["asset:q15.png"]);

  assert.equal(result.additions, 1);
  assert.match(
    result.record.advancedDynamic!.questionGeneratorTs,
    /image_datas: \["asset:q15\.png"\],\n    answer,/,
  );
});

test("appends only new assets to existing question image data", () => {
  const result = addDynamicQuestionAssetReferences({
    question_no: 15,
    text_en: "Question",
    answer: { type: "input", correct: "1" },
    authoringMode: "advanced-dynamic",
    advancedDynamic: {
      paramsGeneratorTs: "() => ({})",
      questionGeneratorTs: `() => ({
  image_datas: ['asset:first.png?width=10'],
  answer: QB.answer.input(1),
})`,
      explanationGeneratorTs: "() => ({})",
      originParamsTs: "{}",
    },
  } as never, ["asset:first.png", "asset:second.png"]);

  assert.equal(result.additions, 1);
  assert.equal(
    result.record.advancedDynamic!.questionGeneratorTs.split("asset:first.png").length - 1,
    1,
  );
  assert.match(result.record.advancedDynamic!.questionGeneratorTs, /asset:second\.png/);
});
