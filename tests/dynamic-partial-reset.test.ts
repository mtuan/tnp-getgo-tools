import assert from 'node:assert/strict';
import test from 'node:test';
import { resetDynamicReviewDraftParts } from '../src/features/v2/pages/dynamic-partial-reset.js';

const record: any = {
  question_no: 4, category: 'Cat', status: 'reviewed', reviewStages: { static: true, dynamic: true },
  text_en: 'Static question 5 + 3?', text_vn: 'Câu hỏi tĩnh 5 + 3?', image_datas: [],
  answer: { type: 'text_choice', choices: { A: '8', B: '7', C: '9' }, correct: 'A' },
  explanation: { en: 'Static explanation', vi: 'Lời giải tĩnh', images: [] },
  authoringMode: 'advanced-dynamic',
  advancedDynamic: {
    paramsGeneratorTs: '() => {\n  return { a: QB.random.int(2, 9) }\n}',
    originParamsTs: '{ a: 5 }',
    questionGeneratorTs: `({ a }) => {
  // keep me
  const total = a + 3
  return {
    question_no: 4,
    category: 'Cat',
    text_en: QB.fmt\`Dynamic \${a} + 3 = ?, {not a brace}\`,
    text_vn: QB.fmt\`Động \${a} + 3?\`,
    image_datas: [],
    answer: QB.answer.fixedChoice('A', [String(total), String(total - 1), String(total + 1)]),
  }
}`,
    explanationGeneratorTs: '({ a }) => {\n  return { en: QB.fmt`Dyn ${a}`, vi: QB.fmt`Dyn ${a}` }\n}',
  },
};

test('resets only the question text and keeps the dynamic answer, explanation and params', async () => {
  const reset = await resetDynamicReviewDraftParts(record, ['question']);
  const code = reset.advancedDynamic!;
  assert.match(code.questionGeneratorTs, /Static question 5 \+ 3\?/);
  assert.match(code.questionGeneratorTs, /String\(total\)/);
  assert.match(code.questionGeneratorTs, /keep me/);
  assert.equal(code.explanationGeneratorTs.includes('Dyn'), true);
  assert.equal(code.paramsGeneratorTs.includes('QB.random.int'), true);
  assert.equal(reset.reviewStages?.dynamic, false);
});

test('resets only the answer and keeps the dynamic question text', async () => {
  const reset = await resetDynamicReviewDraftParts(record, ['answer']);
  const code = reset.advancedDynamic!.questionGeneratorTs;
  assert.match(code, /Dynamic \$\{a\}/);
  assert.doesNotMatch(code, /String\(total\)/);
});

test('resets only the explanation', async () => {
  const reset = await resetDynamicReviewDraftParts(record, ['explanation']);
  assert.equal(reset.advancedDynamic!.questionGeneratorTs.includes('Dynamic'), true);
  assert.equal(reset.advancedDynamic!.explanationGeneratorTs.includes('Dyn'), false);
});

test('resetting every part matches the full reset', async () => {
  const reset = await resetDynamicReviewDraftParts(record, ['question', 'answer', 'explanation']);
  assert.equal(reset.advancedDynamic!.paramsGeneratorTs.includes('QB.random.int'), false);
});
