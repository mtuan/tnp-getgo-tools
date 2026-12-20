import assert from "node:assert/strict";
import test from "node:test";
import type { ContestQuizQuestionRecord } from "../src/shared/domain/models.js";
import { hasUnformattedMath, meaningfulLatexEdits, mergeLatexSpans, needsFullLatex, subscriptIndexedVariables } from "../src/features/ai/main/convert-latex-jobs.js";

const question = (text_en: string) => ({ text_en } as unknown as ContestQuizQuestionRecord);

test("simple indexed lists get Unicode subscripts, not LaTeX", () => {
  assert.equal(subscriptIndexedVariables("Let d1, d2, d3, . . ., d12 be the digits."), "Let d₁, d₂, d₃, …, d₁₂ be the digits.");
  assert.equal(subscriptIndexedVariables("Let d1, d2, ..., d12 be the digits."), "Let d₁, d₂, …, d₁₂ be the digits.");
  assert.equal(subscriptIndexedVariables("Find a1 + a2 + ... + a10."), "Find a₁ + a₂ + ⋯ + a₁₀.");
  // Labels, ordinals, ellipses in prose and text already in LaTeX stay as they are.
  assert.equal(subscriptIndexedVariables("Look at cells A1, B2 and C3."), "Look at cells A1, B2 and C3.");
  assert.equal(subscriptIndexedVariables("The 1st, 2nd and 3rd rows. Wait... then count."), "The 1st, 2nd and 3rd rows. Wait... then count.");
  assert.equal(subscriptIndexedVariables("Let $d_1, d_2$ be digits."), "Let $d_1, d_2$ be digits.");
  // A plain indexed list alone does not need the AI.
  assert.equal(hasUnformattedMath(question("Let d1, d2, d3, . . ., d12 be the digits.")), false);
});

test("Unicode fractions always go to the LaTeX conversion", () => {
  assert.equal(hasUnformattedMath(question("Solve ½x – 1 = 3.")), true);
  assert.equal(hasUnformattedMath(question("She ate 3¾ pizzas.")), true);
  assert.equal(hasUnformattedMath(question("Solve $\\frac{1}{2}x - 1 = 3$.")), false);
  const record = question("Solve ½x – 1 = 3.");
  const edit = { id: "text_en", text: "Solve $\\frac{1}{2}x - 1 = 3$." };
  assert.deepEqual(meaningfulLatexEdits(record, [edit]), [edit]);
});

test("a question with LaTeX anywhere is written fully in LaTeX", () => {
  const mixed = {
    text_en: "Let S = {a, b, {a}, {a, b}} and $A = \\{x \\mid x \\subset S\\}$. What is $n(A)$?",
    explanation: { en: "There are 2 × 2 × 2 = 8 possibilities, so 8 − 2 = 6." },
  } as unknown as ContestQuizQuestionRecord;
  assert.equal(needsFullLatex(mixed), true);
  assert.equal(hasUnformattedMath(mixed), true);
  // Simple math becomes LaTeX in such a question.
  const edit = { id: "explanation.en", text: "There are $2 \\times 2 \\times 2 = 8$ possibilities, so $8 - 2 = 6$." };
  assert.deepEqual(meaningfulLatexEdits(mixed, [edit]), [edit]);
  // Once everything is LaTeX there is nothing left to send.
  const done = {
    text_en: "Let $S = \\{a, b, \\{a\\}, \\{a, b\\}\\}$ and $A = \\{x \\mid x \\subset S\\}$. What is $n(A)$?",
    explanation: { en: "There are $2 \\times 2 \\times 2 = 8$ possibilities." },
  } as unknown as ContestQuizQuestionRecord;
  assert.equal(hasUnformattedMath(done), false);
  // A question with only simple math keeps plain Unicode and is not sent.
  const plain = question("Since ∠ABC = 86° and 2 × 9 = 18, find AB.");
  assert.equal(needsFullLatex(plain), false);
  assert.equal(hasUnformattedMath(plain), false);
  assert.deepEqual(meaningfulLatexEdits(plain, [{ id: "text_en", text: "Since $\\angle ABC = 86^\\circ$ and 2 × 9 = 18, find AB." }]), []);
});

test("a group that has LaTeX is all LaTeX, never mixed with Unicode subscripts", () => {
  assert.equal(mergeLatexSpans("Let d₁, $d_2$, …, d₁₂ be digits."), "Let $d_1, d_2, \\ldots, d_{12}$ be digits.");
  assert.equal(mergeLatexSpans("Then d₁ + d₂ = $\\frac{1}{2}$."), "Then $d_1 + d_2 = \\frac{1}{2}$.");
  assert.equal(mergeLatexSpans("Then $d₁ + d₂ = \\frac{1}{2}$."), "Then $d_1 + d_2 = \\frac{1}{2}$.");
  // Existing joining and prose ellipses are unaffected.
  assert.equal(mergeLatexSpans("$P(29)$ = 2 × 9 = 18"), "$P(29) = 2 \\times 9 = 18$");
  assert.equal(mergeLatexSpans("Wait... then $x$ is odd."), "Wait... then $x$ is odd.");
  // Separate groups keep their own form.
  assert.equal(mergeLatexSpans("Let d₁, d₂ be digits with $\\frac{d_1}{2}$ odd."), "Let d₁, d₂ be digits with $\\frac{d_1}{2}$ odd.");
});
