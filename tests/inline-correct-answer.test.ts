import assert from "node:assert/strict";
import test from "node:test";
import { toRuntimeQuizQuestion } from "@tnp/getgo-logics/runtime";
import { studentInput } from "../src/features/quiz-editor/domain/answer-writing";
import { applyAiAnswer } from "../src/features/quiz-editor/domain/apply-ai-answer";
import { answerFromDraft, inputAnswerDraft } from "../src/features/quiz-editor/domain/input-answer-draft";
import { questionContentMatches } from "../src/features/quiz-editor/domain/question-comparison";
import { checkAgrees } from "../src/features/ai/domain/answer-checks";
import { sanitizePublishedQuestion } from "../src/features/topics/domain/publishing";
import { editInlineCorrectAnswer, editWrittenAnswer, inlineWrittenAnswer } from "../src/features/quiz-editor/domain/inline-correct-answer";

const runtime = (answer: Record<string, unknown>) =>
  toRuntimeQuizQuestion({ question_no: 6, text_en: "Find x.", answer } as unknown as Parameters<typeof toRuntimeQuizQuestion>[0]);

test("a fraction is stored as typed and the player gets a text field", () => {
  for (const original of [{ type: "input", correct: "2" }, { type: "input", correct: 2, inputType: "number" }, { type: "input", correct: "" }]) {
    const edited = editInlineCorrectAnswer(original, "1/3");
    assert.deepEqual(edited, { type: "input", correct: "1/3" });
    assert.equal(runtime(edited).inputType, "text");
    assert.equal(runtime(edited).correctAnswer, "1/3");
  }
});

test("a number typed with its unit leaves only the number to type", () => {
  assert.deepEqual(editWrittenAnswer({ type: "input", correct: "450 km" }, "450 km"), { type: "input", correct: "450", unit: "km" });
  assert.equal(inlineWrittenAnswer({ answer: { type: "input", correct: "450 km" } }), '"450 km"');
  assert.deepEqual(editWrittenAnswer({ type: "input", correct: "450", unit: "km" }, "460"), { type: "input", correct: "460", unit: "km" });
});

test("a numeric answer keeps its settings", () => {
  const answer = { type: "input", correct: "2", inputType: "number", unit: "cm" };
  assert.deepEqual(editInlineCorrectAnswer(answer, "3.5"), { ...answer, correct: "3.5" });
});

test("editing one of several inputs updates the part and the parent list only", () => {
  const answer = { type: "multiple_input", correct: ["1", "2"], inputs: [
    { question_en: "a", correct: "1", inputType: "number" }, { question_en: "b", inputType: "number" },
  ] };
  const edited = editInlineCorrectAnswer(answer, "1/3", 1);
  assert.deepEqual(edited, { type: "multiple_input", correct: ["1", "1/3"], inputs: [
    { question_en: "a", correct: "1", inputType: "number" }, { question_en: "b", correct: "1/3" },
  ] });
  assert.deepEqual(runtime(edited).correctAnswers, ["1", "1/3"]);
});

test("a list of answers with a fraction is stored as text answers", () => {
  assert.deepEqual(editInlineCorrectAnswer({ type: "multiple_answer", correct: ["1"] }, ["1", "1/3"]),
    { type: "multiple_answer", correct: ["1", "1/3"], inputType: "text" });
});

test("values of variables stay as written and still give one input each", () => {
  const edited = editInlineCorrectAnswer({ type: "input", correct: "1" }, "a = 1, b = 2");
  assert.deepEqual(edited, { type: "input", correct: "a = 1, b = 2" });
  assert.deepEqual(runtime(edited).inputParts?.map(part => part.label), ["a =", "b ="]);
});

test("a labelled group keeps its boxes when a value changes", () => {
  const answer = { type: "multiple_input", anyOrder: true, correct: ['{"x":"6","y":"5"}', '{"x":"3","y":"10"}'], inputs: [{ correct: { x: "6", y: "5" } }, { correct: { x: "3", y: "10" } }] };
  assert.deepEqual(editInlineCorrectAnswer(answer, "x = 3, y = 11", 1),
    { ...answer, correct: ['{"x":"6","y":"5"}', '{"x":"3","y":"11"}'], inputs: [answer.inputs[0], { correct: { x: "3", y: "11" } }] });
});

test("the answer box reads the answer notation", () => {
  const before = { type: "input", correct: "21, 22, or 23" };
  const list = editWrittenAnswer(before, "(21, 22, 23)");
  assert.deepEqual(list, { type: "multiple_answer", correct: ["21", "22", "23"], inputType: "number" });
  assert.equal(inlineWrittenAnswer({ answer: list }), "(21, 22, 23)");
  assert.equal(editWrittenAnswer(before, "[21, 22]").orderRequired, true);
  // Not closed yet, or closed like an interval: text, as typed.
  assert.deepEqual(editWrittenAnswer(before, "(21, 22"), { type: "input", correct: "(21, 22" });
  assert.equal(editWrittenAnswer(before, "[1, 5)").correct, "[1, 5)");
  const point = editWrittenAnswer(before, '"(3, 4)"');
  assert.deepEqual(point, { type: "input", correct: "(3, 4)" });
  assert.equal(inlineWrittenAnswer({ answer: point }), '"(3, 4)"');
  assert.equal(studentInput(runtime(editWrittenAnswer(before, "[x] 2, [ ] 3"))).input, "pickAny");
  assert.equal(studentInput(runtime(editWrittenAnswer(before, "12:08 AM"))).input, "time");
  assert.deepEqual(studentInput(runtime(editWrittenAnswer(before, "({ x: 6, y: 5 }, { x: 3, y: 10 })"))), { input: "boxes", count: 4 });
});

test("the answer box keeps a list and the settings of an answer", () => {
  const list = { type: "multiple_answer", correct: ["1", "2"], inputType: "number", separator: " + " };
  assert.deepEqual(editWrittenAnswer(list, "1, 2, 3"), { ...list, correct: ["1", "2", "3"] });
  assert.equal(editWrittenAnswer(list, "(1, 2, 4)").separator, " + ");
  assert.deepEqual(editWrittenAnswer(list, ""), { ...list, correct: [] });
  assert.deepEqual(editWrittenAnswer({ type: "input", correct: "2", inputType: "number", unit: "cm" }, "3.5"), { type: "input", correct: "3.5", inputType: "number", unit: "cm" });
  assert.equal(inlineWrittenAnswer({ answer: { ...list, verify: { $type: "function", source: "() => true" } } }), undefined);
  assert.equal(inlineWrittenAnswer({ answer: { type: "text_choice", correct: "A", choices: { A: "1", B: "2" } } }), undefined);
});

test("7 or 11 typed in the answer box takes either value", () => {
  const either = editWrittenAnswer({ type: "input", correct: "" }, "7 or 11");
  assert.deepEqual(either, { type: "input", correct: "7", accepted: ["7", "11"] });
  assert.equal(inlineWrittenAnswer({ answer: either }), "7 or 11");
  assert.deepEqual(editWrittenAnswer(either, "9"), { type: "input", correct: "9" });
  assert.deepEqual(editWrittenAnswer({ type: "input", correct: "" }, '"7 or 11"'), { type: "input", correct: "7 or 11" });
  // The detailed editor shows and keeps it too.
  const single = { ...inputAnswerDraft({ answer: either }), mode: "single" as const };
  assert.equal(single.inputs[0]!.correct, "7 or 11");
  assert.deepEqual(answerFromDraft(single, either), either);
  const parts = { type: "multiple_input", correct: ["1", "2"], inputs: [{ question_en: "a", correct: "1", inputType: "number" }, { question_en: "b", correct: "2", inputType: "number" }] };
  assert.deepEqual(editInlineCorrectAnswer(parts, "2 or 3", 1), { ...parts, correct: ["1", "2"], inputs: [parts.inputs[0], { ...parts.inputs[1], accepted: ["2", "3"] }] });
});

test("an answer with several right values is published, compared and checked with all of them", () => {
  const answer = { type: "input", correct: "7", accepted: ["7", "11"] };
  const record = { question_no: 1, text_en: "Find a.", answer } as never;
  assert.deepEqual((sanitizePublishedQuestion(record) as { answer: unknown }).answer, answer);
  const same = (other: object) => questionContentMatches({ question_no: 1, text_en: "Find a.", answer: other } as never, record, (_, value) => value as never);
  assert.equal(same({ ...answer }), true);
  assert.equal(same({ type: "input", correct: "7" }), false);
  for (const [value, agrees] of [["11", true], ["7 or 11", true], ["9", false], ["7 or 9", false]] as const)
    assert.equal(checkAgrees(answer, { correctChoice: "", correctValue: value }), agrees, value);
  const applied = applyAiAnswer({ question_no: 1, text_en: "Find a.", answer: { type: "input", correct: "" } } as never,
    { correctChoice: "", correctValue: "7 or 11", explanation: { en: "", vi: "" }, model: "test" } as never);
  assert.deepEqual(applied.answer, answer);
});
