import assert from "node:assert/strict";
import test from "node:test";
import type { ContestQuizQuestionRecord } from "../src/shared/domain/models.js";
import { hasPossibleFormulaPicture, hasUnformattedMath, meaningfulLatexEdits, mergeLatexSpans } from "../src/features/ai/main/convert-latex-jobs.js";

const question = (text_en: string, rest = {}) => ({ text_en, ...rest } as unknown as ContestQuizQuestionRecord);

test("simple math is sent to the LaTeX conversion, text without math is not", () => {
  for (const text of ["Evaluate 1 × 9 + 2 × 9.", "Solve ½x – 1 = 3.", "She ate 3¾ pizzas.", "Let d1, d2, ..., d12 be the digits.", "Find a̅b̅.", "Find 𝑨."])
    assert.equal(hasUnformattedMath(question(text)), true, text);
  for (const text of ["Which animal is the tallest?", "Look at cells A1, B2 and C3.", "Solve $\\frac{1}{2}x - 1 = 3$.", "Tom has 5 apples."])
    assert.equal(hasUnformattedMath(question(text)), false, text);
});

test("a question with a picture in its text, body or choices may hold a formula picture", () => {
  assert.equal(hasPossibleFormulaPicture(question("Look ![Figure](asset:a.png)")), true);
  assert.equal(hasPossibleFormulaPicture(question("Look.", { image_datas: ["asset:a.png"] })), true);
  assert.equal(hasPossibleFormulaPicture(question("Look.", { answer: { type: "image_choice", choices: { A: "asset:a.png" } } })), true);
  assert.equal(hasPossibleFormulaPicture(question("Look.", { image_datas: [], explanation: { en: "![x](asset:a.png)" }, answer: { choices: { A: "1" } } })), false);
});

test("only edits that add LaTeX are kept", () => {
  const record = question("Since 2 × 9 = 18, find AB.");
  const edit = { id: "text_en", text: "Since $2 \\times 9 = 18$, find $AB$." };
  assert.deepEqual(meaningfulLatexEdits(record, [edit]), [edit]);
  assert.deepEqual(meaningfulLatexEdits(record, [{ id: "text_en", text: "Since 2 × 9 = 18,\nfind AB." }]), []);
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

test("prices stay text and never join a formula", () => {
  for (const text of [
    "Jim bought 3 erasers and 4 pens for $ 5.35 . Pam bought 1 eraser and 2 pens for $ 2.35. How much did 1 eraser and 1 pen cost?",
    "- Jim paid $5.35 − $2.35 = $3.00 more.\n- Each group costs $1.50 because $1.50 + $1.50 = $3.00.",
    "He paid $1.50 + $x$ in all.",
  ]) assert.equal(mergeLatexSpans(text), text);
  assert.equal(mergeLatexSpans("A pen costs $5.35 . Then $x$ + 2 = 5."), "A pen costs $5.35 . Then $x + 2 = 5$.");
});
