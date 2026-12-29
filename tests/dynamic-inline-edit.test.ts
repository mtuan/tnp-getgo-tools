import assert from "node:assert/strict";
import test from "node:test";
import type { ContestQuizQuestionRecord } from "../src/shared/domain/models";
import { questionService } from "../src/features/quiz-editor/components/question-service";
import {
  applyDynamicInlineEdits,
  dynamicContentIsFixed,
  setDynamicExplanationImages,
} from "../src/features/quiz-editor/domain/dynamic-inline-edit";

const record: ContestQuizQuestionRecord = {
  question_no: 17,
  authoringMode: "advanced-dynamic",
  advancedDynamic: {
    paramsGeneratorTs: "() => ({ value: QB.rnd.int(1, 9), correct: 'A', choices: { A: 5, B: 6, E: 'Other' } })",
    originParamsTs: "{ value: 3, correct: 'A', choices: { A: 5, B: 6, E: 'Other' } }",
    questionGeneratorTs: "({ value, correct, choices }) => ({ question_no: 17, text_en: `Value ${value}`, text_vn: `Giá trị ${value}`, answer: { type: 'text_choice', correct, choices } })",
    explanationGeneratorTs: "({ value }) => ({ en: `The value is ${value}.`, vi: `Giá trị là ${value}.` })",
  },
};

test("dynamic inline edits rewrite raw text while retaining generator expressions", async () => {
  const original = await questionService.generateDynamicInProcess(record, true);
  const edited = {
    ...record,
    ...original.question,
    text_en: "Updated value 3!",
    answer: {
      ...original.question.answer,
      choices: { ...original.question.answer.choices, E: "None" },
    },
    explanation: { ...original.question.explanation, en: "The updated value is 3." },
  } as ContestQuizQuestionRecord;

  const changed = await applyDynamicInlineEdits(record, original, edited);
  const originalPreview = await questionService.generateDynamicInProcess(changed, true);
  const randomPreview = await questionService.generateDynamicInProcess(changed, false);

  assert.equal(originalPreview.question.text_en, "Updated value 3!");
  assert.match(String(randomPreview.question.text_en), /^Updated value [1-9]!$/);
  assert.equal(originalPreview.question.answer.choices?.E, "None");
  assert.equal(originalPreview.question.explanation?.en, "The updated value is 3.");
  assert.match(String(randomPreview.question.explanation?.en), /^The updated value is [1-9]\.$/);
  assert.equal(changed.advancedDynamic!.paramsGeneratorTs.includes("QB.rnd.int(1, 9)"), true);
  assert.match(changed.advancedDynamic!.questionGeneratorTs, /\$\{value\}/);
  assert.match(changed.advancedDynamic!.explanationGeneratorTs, /\$\{value\}/);
});

test("dynamic inline edits update separate correct and choice origin fixtures", async () => {
  const original = await questionService.generateDynamicInProcess(record, true);
  const changed = await applyDynamicInlineEdits(record, original, {
    ...record,
    ...original.question,
    answer: {
      ...original.question.answer,
      correct: "B",
      choices: { ...original.question.answer.choices, A: 50 },
    },
  } as ContestQuizQuestionRecord);
  const originPreview = await questionService.generateDynamicInProcess(changed, true);

  assert.equal(originPreview.question.answer.correct, "B");
  assert.equal(originPreview.question.answer.choices?.A, 50);
  assert.match(changed.advancedDynamic!.paramsGeneratorTs, /QB\.rnd\.int\(1, 9\)/);
});

test("dynamic inline edits replace the origin answer fixture without changing random logic", async () => {
  const answerRecord: ContestQuizQuestionRecord = {
    ...record,
    advancedDynamic: {
      paramsGeneratorTs: "() => ({ value: QB.rnd.int(1, 9), answer: QB.answer.choice('A', { A: 5, B: 6, E: 'Other' }) })",
      originParamsTs: "{ value: 3, answer: QB.answer.fixedChoice('A', { A: 5, B: 6, E: 'Other' }) }",
      questionGeneratorTs: "({ value, answer }) => ({ question_no: 17, text_en: `Value ${value}`, answer })",
      explanationGeneratorTs: "({ value }) => ({ en: `The value is ${value}.` })",
    },
  };
  const original = await questionService.generateDynamicInProcess(answerRecord, true);
  const changed = await applyDynamicInlineEdits(answerRecord, original, {
    ...answerRecord,
    ...original.question,
    answer: {
      ...original.question.answer,
      correct: "B",
      choices: { A: 50, B: 60, E: "None of these" },
      otherChoiceKey: "E",
    },
  } as ContestQuizQuestionRecord);
  const originPreview = await questionService.generateDynamicInProcess(changed, true);
  const randomPreview = await questionService.generateDynamicInProcess(changed, false);

  assert.deepEqual(originPreview.question.answer, {
    type: "text_choice",
    correct: "B",
    choices: { A: 50, B: 60, E: "None of these" },
    otherChoiceKey: "E",
  });
  assert.notDeepEqual(randomPreview.question.answer, originPreview.question.answer);
  assert.match(changed.advancedDynamic!.paramsGeneratorTs, /QB\.rnd\.int\(1, 9\)/);
  assert.match(changed.advancedDynamic!.paramsGeneratorTs, /QB\.answer\.choice\('A', \{ A: 5, B: 6, E: 'Other' \}\)/);
  assert.match(changed.advancedDynamic!.questionGeneratorTs, /text_en: `Value \$\{value\}`/);
});

test("later wording edits keep the same dynamic placeholder", async () => {
  const original = await questionService.generateDynamicInProcess(record, true);
  const first = await applyDynamicInlineEdits(record, original, {
    ...record,
    ...original.question,
    text_en: "First value 3",
  } as ContestQuizQuestionRecord);
  const firstPreview = await questionService.generateDynamicInProcess(first, true);
  const second = await applyDynamicInlineEdits(first, firstPreview, {
    ...first,
    ...firstPreview.question,
    text_en: "Second value 3",
  } as ContestQuizQuestionRecord);
  const randomPreview = await questionService.generateDynamicInProcess(second, false);

  assert.match(String(randomPreview.question.text_en), /^Second value [1-9]$/);
  assert.equal((second.advancedDynamic!.questionGeneratorTs.match(/\$\{value\}/g) ?? []).length, 2);
});

test("dynamic inline edits delete an image literal while preserving generator logic", async () => {
  const withImages: ContestQuizQuestionRecord = {
    ...record,
    advancedDynamic: {
      ...record.advancedDynamic!,
      questionGeneratorTs: "({ value, correct, choices }) => ({ question_no: 17, text_en: `Value ${value}`, image_datas: ['asset:first.png', 'asset:second.png'], answer: { type: 'text_choice', correct, choices } })",
    },
  };
  const original = await questionService.generateDynamicInProcess(withImages, true);
  const changed = await applyDynamicInlineEdits(withImages, original, {
    ...withImages,
    ...original.question,
    image_datas: ["asset:second.png"],
  } as ContestQuizQuestionRecord);
  const originalPreview = await questionService.generateDynamicInProcess(changed, true);
  const randomPreview = await questionService.generateDynamicInProcess(changed, false);

  assert.deepEqual(originalPreview.question.image_datas, ["asset:second.png"]);
  assert.deepEqual(randomPreview.question.image_datas, ["asset:second.png"]);
  assert.match(String(randomPreview.question.text_en), /^Value [1-9]$/);
});

test("solution images are added to, replaced in and removed from the explanation code", async () => {
  const images = async (question: ContestQuizQuestionRecord) =>
    (await questionService.generateDynamicInProcess(question, true)).question.explanation?.images ?? [];
  const added = await setDynamicExplanationImages(record, ["asset:solution.svg"]);
  assert.deepEqual(await images(added), ["asset:solution.svg"]);
  assert.match(added.advancedDynamic!.explanationGeneratorTs, /The value is \$\{value\}/);
  const replaced = await setDynamicExplanationImages(added, ["asset:other.svg"]);
  assert.deepEqual(await images(replaced), ["asset:other.svg"]);
  assert.deepEqual(await images(await setDynamicExplanationImages(replaced, [])), []);
});

test("a solution picture only suits a question whose versions are all alike", () => {
  const question = (value: number, choice = "A") => ({
    text_en: `Value ${value}`, answer: { correct: choice }, explanation: { en: `The value is ${value}.` },
  });
  assert.equal(dynamicContentIsFixed(question(3), [question(3), question(3, "B")]), true);
  assert.equal(dynamicContentIsFixed(question(3), [question(3), question(4)]), false);
});
