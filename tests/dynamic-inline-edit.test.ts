import assert from "node:assert/strict";
import test from "node:test";
import type { ContestQuizQuestionRecord } from "../src/shared/domain/models";
import { questionService } from "../src/features/quiz-editor/components/question-service";
import {
  applyDynamicInlineEdits,
  DynamicInlineLogicEditError,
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

test("dynamic inline edits reject changes to generated logic", async () => {
  const original = await questionService.generateDynamicInProcess(record, true);
  await assert.rejects(
    () => applyDynamicInlineEdits(record, original, {
      ...record,
      ...original.question,
      answer: { ...original.question.answer, correct: "B" },
    } as ContestQuizQuestionRecord),
    DynamicInlineLogicEditError,
  );
  await assert.rejects(
    () => applyDynamicInlineEdits(record, original, {
      ...record,
      ...original.question,
      answer: {
        ...original.question.answer,
        choices: { ...original.question.answer.choices, A: 50 },
      },
    } as ContestQuizQuestionRecord),
    DynamicInlineLogicEditError,
  );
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
