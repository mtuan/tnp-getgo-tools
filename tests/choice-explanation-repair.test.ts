import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalExpression, explanationRows, needsChoiceExplanationRepair, validateChoiceExplanation } from '../scripts/fix-v3-choice-explanations.mts';

const answer = { correct: 'C', choices: {
  A: '2 + 0 + 0 + 3', B: '2 x 0 x 0 x 3', C: '(2 + 0) x (0 + 3)', D: '20 x 0 x 3', E: '(2 x 0) + (0 x 3)',
} };
const corrected = `Evaluate each expression:
- A: 2 + 0 + 0 + 3 = 5
- B: 2 × 0 × 0 × 3 = 0
- C: (2 + 0) × (0 + 3) = 6
- D: 20 × 0 × 3 = 0
- E: (2 × 0) + (0 × 3) = 0

The greatest value is 6, so C is correct.`;

test('maps equivalent multiplication notation and parentheses', () => {
  assert.equal(canonicalExpression('(2 × 0) + (0 × 3)'), canonicalExpression('(2 x 0) + (0 x 3)'));
});

test('extracts choice labels and expressions from calculation bullets', () => {
  assert.deepEqual(explanationRows(corrected).map(row => [row.label, row.expression]), [
    ['A', '2 + 0 + 0 + 3'], ['B', '2 × 0 × 0 × 3'], ['C', '(2 + 0) × (0 + 3)'],
    ['D', '20 × 0 × 3'], ['E', '(2 × 0) + (0 × 3)'],
  ]);
});

test('accepts a complete letter-expression mapping and correct conclusion', () => {
  assert.doesNotThrow(() => validateChoiceExplanation(corrected, answer, 'en'));
});

test('rejects missing labels and a wrong conclusion letter', () => {
  const unlabeled = corrected.replace(/- [A-E]: /gu, '- ').replace('C is correct', 'D is correct');
  assert.throws(() => validateChoiceExplanation(unlabeled, answer, 'en'), /choice A must appear exactly once/);
});

test('detects dynamic explanations that list calculations without actual answer labels', () => {
  assert.equal(needsChoiceExplanationRepair({ answer, explanation: { en: corrected, vi: corrected }, dynamic: {
    explanationGeneratorTs: '({ answer }) => QB.fmt`- ${sum}\n- ${product}`',
  } }), true);
});

test('does not flag an unrelated bullet list merely because it interpolates values', () => {
  assert.equal(needsChoiceExplanationRepair({ answer, explanation: {
    en: '- First fact = 1\n- Second fact = 2', vi: '- Dữ kiện một = 1\n- Dữ kiện hai = 2',
  }, dynamic: { explanationGeneratorTs: '() => QB.fmt`- ${first}\n- ${second}`' } }), false);
});
