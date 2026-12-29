import assert from "node:assert/strict";
import test from "node:test";
import type { ContestQuizQuestionRecord } from "../src/shared/domain/models.js";
import { changedSymbolEdits, symbolFixProblems } from "../src/features/ai/domain/symbol-fixes.js";
import { fixSymbolsContext, parseFixSymbolsRequest, symbolCheckGroups } from "../src/features/ai/main/fix-symbols-jobs.js";
import { aiSkillModulesFor } from "../src/features/ai/main/ai-skill.js";

const record = (text_en: string, text_vn: string, choices: Record<string, string> = { A: "3", B: "7" }) => ({
  question_no: 1, text_en, text_vn, image_datas: [], answer: { type: "text_choice", choices, correct: "A" },
  explanation: { en: "So ! = 6.", vi: "Vậy ! = 6." },
}) as unknown as ContestQuizQuestionRecord;

test("wrong letters, exponents, units and missing formulas can be corrected", () => {
  const cases: Array<[string, string]> = [
    ["Find the value of ! in 1, 2, !.", "Find the value of x in 1, 2, x."],
    ["For 3=?, find the digit in the ones place.", "For 3¹⁰, find the digit in the ones place."],
    ["In the figure, -./0 is a square of 16 cm; .", "In the figure, ABCD is a square of 16 cm²."],
    ["Find the value of .", "Find the value of $\\frac{m}{n}$."],
    ["Bao nhiêu l\ufffd\ufffdt chơi?", "Bao nhiêu lượt chơi?"],
  ];
  for (const [before, after] of cases)
    assert.deepEqual(symbolFixProblems(record(before, "Tìm số."), before, [{ id: "text_en", text: after }]), [], before);
});

test("printed words and pictures cannot change", () => {
  const before = "Find the value of ! ![Figure](asset:a.png)";
  const question = record(before, "Tìm số thay cho dấu ! trong dãy số");
  assert.match(symbolFixProblems(question, before, [{ id: "text_en", text: "Calculate the value of x ![Figure](asset:a.png)" }])[0], /changes words.*find, calculate/);
  assert.match(symbolFixProblems(question, before, [{ id: "text_en", text: "Find the value of x" }])[0], /changes a picture/);
  assert.match(symbolFixProblems(question, before, [{ id: "choices.Z", text: "1" }])[0], /not a field/);
  assert.match(symbolFixProblems(question, before, [{ id: "text_en", text: `${before} $\\hfill$` }])[0], /hfill/);
});

test("a translation around a wrong symbol may change a few words, a printed one may not", () => {
  const english = "Find the value of ! in the sequence";
  const vietnamese = "Tìm số thay cho dấu ! trong dãy số";
  const edit = [{ id: "text_vn", text: "Tìm giá trị của x trong dãy số" }];
  assert.deepEqual(symbolFixProblems(record(english, vietnamese), english, edit), []);
  assert.match(symbolFixProblems(record(english, vietnamese), `${english}\n${vietnamese}`, edit)[0], /changes words/);
});

test("edits that change nothing are left out", () => {
  const question = record("Find x.", "Tìm x.");
  assert.deepEqual(changedSymbolEdits(question, [{ id: "text_en", text: "Find x." }, { id: "choices.A", text: "9" }]), [{ id: "choices.A", text: "9" }]);
});

test("the comparison gets the import rules", () => {
  assert.deepEqual(aiSkillModulesFor("getgo-pdf-symbols-v1"), ["import"]);
});

test("the request keeps each quiz once and needs a quiz", () => {
  const quiz = { topicId: "seamo", quizId: "seamo-b-2019", title: "PAPER B 2019" };
  const request = parseFixSymbolsRequest({ title: "B", route: "/v2", provider: "auto", quizzes: [quiz, quiz] });
  assert.equal(request.quizzes.length, 1);
  assert.equal((fixSymbolsContext(request) as { jobTasks: unknown[] }).jobTasks.length, 1);
  assert.throws(() => parseFixSymbolsRequest({ title: "B", route: "/v2", provider: "auto", quizzes: [] }));
});

test("neighbouring questions share their pages, and one without a page gets every known page", () => {
  const question = (number: number, pages?: number[]) => ({ id: `q${number}`, ...(pages ? { sourceContent: { pages } } : {}) });
  const questions = [1, 2, 3, 4, 5, 6].map(number => question(number, [2])).concat([question(7, [3]), question(8)]);
  const groups = symbolCheckGroups(questions as never);
  assert.deepEqual(groups.map(group => [group.questions.length, group.pages]), [[6, [2]], [2, [2, 3]]]);
});
