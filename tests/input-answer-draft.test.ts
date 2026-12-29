import assert from "node:assert/strict";
import test from "node:test";
import { isAnswerCorrect } from "@tnp/getgo-logics/domain";
import { toRuntimeQuizQuestion } from "@tnp/getgo-logics/runtime";
import { answerFromDraft, draftProblem, emptyInput, inputAnswerDraft, inputProblem, openedAnswerDraft, orderProblem, switchedAnswerDraft, withAnswerMode, withInputType } from "../src/features/quiz-editor/domain/input-answer-draft";

type Answer = Record<string, unknown>;
const runtime = (answer: Answer) =>
  toRuntimeQuizQuestion({ question_no: 1, text_en: "Q", answer } as unknown as Parameters<typeof toRuntimeQuizQuestion>[0]);

test("applying without a change keeps the stored answer", () => {
  const answers: Answer[] = [
    { type: "input", correct: "24", inputType: "number", unit: "cm", solutionRequired: true },
    { type: "input", correct: { a: "11", b: "12" } },
    { type: "multiple_answer", correct: ["1", "2"], inputType: "number", orderRequired: true, separator: "+", verify: { $type: "function", source: "() => true" } },
    { type: "multiple_input", correct: ["5", '["1","2"]'], inputs: [
      { question_en: "a", question_vn: "b", correct: "5", inputType: "number", unit: "cm", solutionRequired: true },
      { question_en: "c", type: "multiple_answer", correct: ["1", "2"], inputType: "number", separator: "," },
    ] },
  ];
  for (const answer of answers) assert.deepEqual(answerFromDraft(inputAnswerDraft({ answer }), answer), answer);
});

test("a plain list shown as a) and b) opens as two labelled inputs", () => {
  const question = { text_en: "a) How many? b) How many more?", answer: { type: "input", correct: "6, 26" } };
  const draft = inputAnswerDraft(question);
  assert.equal(draft.mode, "inputs");
  assert.deepEqual(draft.inputs.map(input => [input.labelEn, input.correct]), [["a)", "6"], ["b)", "26"]]);
  assert.deepEqual(answerFromDraft(draft, question.answer), { type: "input", correct: { a: "6", b: "26" } });
  assert.deepEqual(question.answer, { type: "input", correct: "6, 26" });
});

test("a dropdown is marked by its option, also with a formula as its text", () => {
  const original = { type: "input", correct: "Red" };
  const draft = inputAnswerDraft({ answer: original });
  const input = withInputType(draft.inputs[0]!, "dropdown");
  assert.equal(draftProblem({ ...draft, inputs: [input] }), true);
  const answer = answerFromDraft({ ...draft, inputs: [{ ...input, labelVn: "**Màu**", options: [{ textEn: "Red", textVn: "Đỏ" }, { textEn: "$x^2$", textVn: "" }], correctOption: 1 }] }, original);
  assert.equal(answer.correct, "Option 2");
  assert.equal(isAnswerCorrect(runtime(answer), "Option 2"), true);
  assert.equal(isAnswerCorrect(runtime(answer), "Red"), false);
  assert.deepEqual(answerFromDraft(inputAnswerDraft({ answer }), answer), answer);
});

test("switching kinds carries the values over", () => {
  const list = { type: "multiple_answer", correct: ["3", "4"], inputType: "number" };
  const inputs = withAnswerMode(inputAnswerDraft({ answer: list }), "inputs");
  assert.deepEqual(inputs.inputs.map(input => input.correct), ["3", "4"]);
  const labelled = { ...inputs, inputs: inputs.inputs.map((input, index) => ({ ...input, labelEn: ["Length", "Width"][index]!, unit: "cm" })) };
  const answer = answerFromDraft(labelled, list);
  assert.equal(answer.type, "multiple_input");
  assert.equal(isAnswerCorrect(runtime(answer), '["3","4"]'), true);
  assert.equal(isAnswerCorrect(runtime(answer), '["4","3"]'), false);
  assert.equal(draftProblem({ ...labelled, inputs: [...labelled.inputs, emptyInput()] }), true);
});

test("an image answer starts from the explanation's picture and leaves nothing behind when it changes back", () => {
  const typed = { type: "input", correct: "A big triangle", inputType: "text" };
  const explanation = { images: ["asset:five-triangles.svg"] };
  const image = answerFromDraft(withAnswerMode(inputAnswerDraft({ answer: typed, explanation }), "image"), typed);
  assert.deepEqual(image, { type: "image", correct: "asset:five-triangles.svg" });
  const draft = inputAnswerDraft({ answer: image });
  assert.equal(draft.mode, "image");
  assert.equal(draftProblem(draft), false);
  assert.equal(draftProblem(withAnswerMode(draft, "single")), true);
});

const twoWays = (first: string, second: string, secondType: "text" | "number" = "number") => ({
  ...inputAnswerDraft({ answer: { type: "input", correct: "x" } }), mode: "inputs" as const,
  inputs: [{ ...emptyInput(), labelVn: "Cách 1", inputType: "text" as const, correct: first },
    { ...emptyInput(), labelVn: "Cách 2", inputType: secondType, correct: second }],
});

test("several inputs that each take a list can be applied, are marked by position and reopen the same", () => {
  const draft = twoWays("(10, 58, 32)", "(20, 36, 44)");
  assert.equal(draftProblem(draft), false);
  const answer = answerFromDraft(draft, { type: "input", correct: "10 + 58 + 32, 20 + 36 + 44" });
  const right = (first: string[], second: string[]) => isAnswerCorrect(runtime(answer), JSON.stringify([JSON.stringify(first), JSON.stringify(second)]));
  assert.equal(right(["10", "58", "32"], ["20", "36", "44"]), true);
  assert.equal(right(["32", "10", "58"], ["44", "20", "36"]), true);
  assert.equal(right(["10", "58", "32"], ["20", "36", "45"]), false);
  assert.equal(right(["20", "36", "44"], ["10", "58", "32"]), false);
  const reopened = inputAnswerDraft({ answer });
  assert.deepEqual(reopened.inputs.map(input => [input.correct, input.inputType, input.labelVn]),
    [["(10, 58, 32)", "text", "Cách 1"], ["(20, 36, 44)", "number", "Cách 2"]]);
  assert.deepEqual(answerFromDraft(reopened, answer), answer);
});

test("a single input takes a list, with its label and unit", () => {
  const original = { type: "input", correct: "5", solutionRequired: true };
  const draft = inputAnswerDraft({ answer: original });
  const input = { ...draft.inputs[0]!, correct: "[1, 5, 7]", labelEn: "x =" };
  const answer = answerFromDraft({ ...draft, inputs: [input] }, original);
  assert.deepEqual(answer, { type: "multiple_answer", correct: ["1", "5", "7"], inputType: "number", label_en: "x =", orderRequired: true, solutionRequired: true });
  assert.equal(isAnswerCorrect(runtime(answer), '["1","5","7"]'), true);
  assert.equal(isAnswerCorrect(runtime(answer), '["7","5","1"]'), false);
  const reopened = inputAnswerDraft({ answer });
  assert.deepEqual([reopened.mode, reopened.inputs[0]!.correct], ["single", "[1, 5, 7]"]);
  assert.deepEqual(answerFromDraft(reopened, answer), answer);
});

test("a list that students could not enter says why", () => {
  const problem = (correct: string, inputType: "text" | "number" | "time" = "number") => inputProblem({ ...emptyInput(), correct, inputType });
  assert.equal(problem("[1, x]"), "listNumber");
  assert.equal(problem("[1, x]", "text"), undefined);
  assert.equal(problem("[]"), "values");
  assert.equal(problem("(5, 5)"), "duplicateValues");
  assert.equal(problem("[5, 5]"), undefined);
  assert.equal(problem("[1, 2]", "time"), "listType");
});

test("a list whose values carry labels opens as one input each, and keeps its verifier", () => {
  const verify = { $type: "function", source: "([A, B]) => A + B === 5" };
  const answer = { type: "multiple_answer", correct: ["A: 2", "B: 3"], inputType: "text", orderRequired: true, separator: ",", verify };
  const draft = inputAnswerDraft({ answer });
  assert.equal(draft.mode, "inputs");
  assert.deepEqual(draft.inputs.map(input => [input.labelEn, input.correct]), [["A:", "2"], ["B:", "3"]]);
  const saved = answerFromDraft(draft, answer);
  assert.deepEqual(saved, { type: "input", correct: { A: "2", B: "3" }, verify });
  assert.deepEqual(inputAnswerDraft({ answer: saved }).inputs.map(input => input.labelEn), ["A:", "B:"]);
  // The verifier takes one value per input, so it goes when an input is added.
  assert.equal(answerFromDraft({ ...draft, inputs: [...draft.inputs, { ...emptyInput(), labelEn: "C:", correct: "1" }] }, answer).verify, undefined);
});

test("values of variables open as one input each and are stored as written", () => {
  const answer = { type: "input", correct: "a = 2430, b = 2431" };
  const draft = inputAnswerDraft({ answer });
  assert.deepEqual(draft.inputs.map(input => [input.labelEn, input.correct]), [["a =", "2430"], ["b =", "2431"]]);
  assert.deepEqual(answerFromDraft(draft, answer), answer);
  const equation = { ...draft, inputs: draft.inputs.map(input => ({ ...input, inputType: "text" as const, correct: "2x + 1" })) };
  assert.equal(answerFromDraft(equation, answer).type, "multiple_input");
});

test("one of several number inputs takes labelled numbers, and keeps them when reopened", () => {
  const answer = { type: "multiple_input", correct: ["x = 6, y = 5", "x = 3, y = 10"], inputs: [
    { correct: "x = 6, y = 5", inputType: "number", label_vn: "Cặp 1" }, { correct: "x = 3, y = 10", inputType: "number", label_vn: "Cặp 2" },
  ] };
  const draft = inputAnswerDraft({ answer });
  assert.equal(draftProblem(draft), false);
  assert.deepEqual(answerFromDraft(draft, answer), answer);
  for (const correct of ["x = 3, y = 2x", "x = 3 or 4", "x: hai, y: 3"])
    assert.equal(draftProblem({ ...draft, inputs: [{ ...draft.inputs[0]!, correct }, draft.inputs[1]!] }), true, correct);
});

test("a typed order becomes items with the question's own formulas, and back", () => {
  const typed = { type: "input", correct: "5^273, 3^455, 2^728", solutionRequired: true };
  const draft = withAnswerMode(inputAnswerDraft({ text_en: "Arrange $5^{273}$, $2^{728}$, $3^{455}$.", answer: typed }), "order");
  assert.deepEqual(draft.items.map(item => item.textEn), ["$5^{273}$", "$3^{455}$", "$2^{728}$"]);
  const withOther = { ...draft, items: [...draft.items, { textEn: "![](asset:a.svg)", textVn: "", used: false }] };
  const answer = answerFromDraft(withOther, typed);
  assert.deepEqual(answer, {
    type: "multiple_answer", correct: ["5^273", "3^455", "2^728"], inputType: "text", orderRequired: true, solutionRequired: true,
    options: [
      { value: "5^273", text_en: "$5^{273}$" }, { value: "3^455", text_en: "$3^{455}$" }, { value: "2^728", text_en: "$2^{728}$" },
      { value: "Option 4", text_en: "![](asset:a.svg)" },
    ],
  });
  assert.equal(isAnswerCorrect(runtime(answer), '["5^273","3^455","2^728"]'), true);
  assert.equal(isAnswerCorrect(runtime(answer), '["3^455","5^273","2^728"]'), false);
  const reopened = inputAnswerDraft({ answer });
  assert.equal(reopened.mode, "order");
  assert.deepEqual(reopened.items.map(item => item.used), [true, true, true, false]);
  assert.deepEqual(answerFromDraft(reopened, answer), answer);
  const list = answerFromDraft(withAnswerMode(reopened, "list"), answer);
  assert.deepEqual(list, { type: "multiple_answer", correct: ["5^273", "3^455", "2^728"], inputType: "text", orderRequired: true, solutionRequired: true });
});

test("items to pick in order need two different items and one that is used", () => {
  const item = (textEn: string, used = true) => ({ textEn, textVn: "", used });
  assert.equal(orderProblem([item("A"), item("")]), "orderItems");
  assert.equal(orderProblem([item("A", false), item("B", false)]), "orderUsed");
  assert.equal(orderProblem([item("A"), item("A", false)]), "orderDuplicates");
  assert.equal(orderProblem([item("A"), item("B", false)]), undefined);
});

test("a typed time with p.m. becomes a time to pick with AM or PM", () => {
  const draft = inputAnswerDraft({ answer: { type: "input", correct: "12:08 p.m." } });
  const picked = { ...draft, inputs: [withInputType(draft.inputs[0]!, "time")] };
  assert.equal(draftProblem(picked), false);
  const answer = answerFromDraft(picked, { type: "input", correct: "12:08 p.m." });
  assert.deepEqual(answer, { type: "input", correct: "12:08", inputType: "time", timeFormat: "12h" });
  assert.deepEqual(answerFromDraft(inputAnswerDraft({ answer }), answer), answer);
  assert.equal(withInputType(picked.inputs[0]!, "text").correct, "12:08 PM");
});

const pairs = { type: "multiple_input", correct: ['{"x":"6","y":"5"}', '{"x":"3","y":"10"}'], anyOrder: true,
  inputs: [{ label_vn: "Cặp 1", correct: { x: "6", y: "5" } }, { label_vn: "Cặp 2", correct: { x: "3", y: "10" } }] };

test("an answer opens in the notation, and a new one is stored in the fields questions use", () => {
  const question = { answer: { type: "input", correct: "x = 6, y = 5 and x = 3, y = 10", solutionRequired: true } as Answer };
  const draft = openedAnswerDraft(question);
  assert.equal(draft.mode, "written");
  const written = { ...draft, written: "({ x: 6, y: 5 }, { x: 3, y: 10 })" };
  assert.deepEqual(answerFromDraft(written, question.answer), { ...pairs, inputs: pairs.inputs.map(({ correct }) => ({ correct })), solutionRequired: true });
  assert.equal(draftProblem({ ...draft, written: "(1, 2" }), true);
  const length = openedAnswerDraft({ answer: { type: "input", correct: "24", unit: "cm" } });
  assert.deepEqual([length.written, length.unit], ["24", "cm"]);
});

test("groups keep their labels and any order in the notation and in the detailed editor", () => {
  const draft = openedAnswerDraft({ answer: pairs });
  assert.deepEqual([draft.mode, draft.written], ["written", "({ x: 6, y: 5 }, { x: 3, y: 10 })"]);
  const same = answerFromDraft(draft, pairs);
  assert.deepEqual(same, pairs);
  const detailed = switchedAnswerDraft(draft, "inputs", { answer: pairs });
  assert.deepEqual(detailed.inputs.map(input => input.correct), ["x = 6, y = 5", "x = 3, y = 10"]);
  assert.deepEqual(answerFromDraft(detailed, pairs).inputs, pairs.inputs);
  assert.equal(answerFromDraft(detailed, pairs).anyOrder, true);
});

test("an answer the notation would shorten opens in the detailed editor", () => {
  const verify = { $type: "function", source: "() => true" };
  for (const answer of [
    { type: "multiple_answer", correct: ["1", "2"], inputType: "number", verify },
    { type: "input", correct: "Red", inputType: "dropdown", options: [{ value: "Red", text_en: "Red" }, { value: "Blue", text_en: "Blue" }] },
    { type: "multiple_input", correct: ["1", "2"], inputs: [{ question_en: "One", correct: "1" }, { question_en: "Two", correct: "2" }] },
  ] as Answer[]) {
    const draft = openedAnswerDraft({ answer });
    assert.notEqual(draft.mode, "written");
    assert.deepEqual(answerFromDraft(draft, answer), answer);
  }
});

test("a stored point stays text in both editors", () => {
  const answer = { type: "input", correct: "(3, 4)" };
  const draft = openedAnswerDraft({ answer });
  assert.equal(draft.written, '"(3, 4)"');
  assert.equal(answerFromDraft(draft, answer).correct, "(3, 4)");
  assert.deepEqual(answerFromDraft(switchedAnswerDraft(draft, "single", { answer }), answer), answer);
});

test("items to pick in any order open in the notation and in the item table", () => {
  const answer = { type: "multiple_answer", correct: ["2", "5"], inputType: "text", options: ["2", "3", "5"].map(value => ({ value, text_en: value })) };
  const draft = openedAnswerDraft({ answer });
  assert.deepEqual([draft.mode, draft.written], ["written", "[x] 2, [ ] 3, [x] 5"]);
  assert.deepEqual(answerFromDraft(draft, answer), answer);
  const table = switchedAnswerDraft(draft, "order", { answer });
  assert.deepEqual([table.orderRequired, table.items.map(item => item.used)], [false, [true, false, true]]);
  assert.deepEqual(answerFromDraft(table, answer), answer);
  const ordered = answerFromDraft({ ...table, orderRequired: true }, answer);
  assert.deepEqual([ordered.correct, ordered.orderRequired], [["2", "5"], true]);
  const list = switchedAnswerDraft(openedAnswerDraft({ answer: { type: "input", correct: "2" } }), "order", { answer: { type: "input", correct: "2" } });
  assert.equal(list.orderRequired, true);
});
