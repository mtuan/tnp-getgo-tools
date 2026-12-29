import assert from "node:assert/strict";
import test from "node:test";
import { applyAiAnswer } from "../src/features/quiz-editor/domain/apply-ai-answer.js";
import { dynamicStarterFields } from "../src/features/quiz-editor/domain/dynamic-starter.js";
import { normalizeQuestionDraft } from "../src/features/quiz-editor/domain/normalize-question.js";
import { questionContentDifferences, type ComparableQuestion } from "../src/features/quiz-editor/domain/question-comparison.js";
import { keepsEnglishChoices, planVietnameseChoices, splitBilingualChoice, vietnameseChoiceProblems, withCleanVietnameseChoices, withPlannedChoices } from "../src/features/quiz-editor/domain/vietnamese-choices.js";
import { dynamicWithVietnameseChoices, withOtherChoiceVi } from "../src/features/quiz-editor/domain/vietnamese-choices-dynamic.js";
import { sanitizePublishedQuestion } from "../src/features/topics/domain/publishing.js";
import { choicesPlanOf, parseTranslateChoicesRequest } from "../src/features/ai/main/translate-choices-jobs.js";
import type { ContestQuizQuestionRecord } from "../src/shared/domain/models.js";

const none = "None of the above", noneVi = "Không có đáp án nào đúng";

test("the scan leaves numbers, formulas, pictures and finished questions alone", () => {
  const kind = (choices: Record<string, unknown>, extra = {}) => planVietnameseChoices({ choices, ...extra }, "Bạn Anna có mấy quả táo?").kind;
  assert.equal(kind({ A: 1, B: "12 cm", C: "$x + 1$", D: "asset:a.png", E: "Anna", F: '#math:{"latex":"\\\\frac{1}{3}","inline":true}#' }), "done");
  assert.equal(kind({ A: "Monday" }, { choices_vn: { A: "Thứ Hai" } }), "done");
  assert.deepEqual(planVietnameseChoices({ choices: { A: "Lên trên", B: "Xuống dưới" } }, ""), { kind: "done", reason: "vietnamese" });
});

test("repeated phrases and options with both languages need no AI", () => {
  const answer = { type: "text_choice", correct: "A", choices: { A: "Up / Lên trên", B: 3, C: none } };
  const plan = planVietnameseChoices(answer, "");
  assert.equal(plan.kind, "ready");
  assert.deepEqual(withPlannedChoices(answer, plan as Extract<typeof plan, { kind: "ready" }>),
    { ...answer, choices: { A: "Up", B: 3, C: none }, choices_vn: { A: "Lên trên", C: noneVi } });
  assert.deepEqual(splitBilingualChoice("3 apples (3 quả táo)"), { en: "3 apples", vi: "3 quả táo" });
  assert.equal(splitBilingualChoice("3 apples (4 quả táo)"), undefined);
});

test("the AI's options are refused when a number, a letter or a printed word changes", () => {
  const answer = { choices: { A: "3 red apples", B: "Go up Đi lên" } };
  const plan = planVietnameseChoices(answer, "");
  assert.ok(plan.kind === "ai");
  assert.deepEqual([plan.translate, plan.split], [["A"], ["B"]]);
  const check = (vi: string, en: string) => vietnameseChoiceProblems(answer, plan, { translations: [{ key: "A", vi }], splits: [{ key: "B", en, vi: "Đi lên" }] });
  assert.deepEqual(check("3 quả táo đỏ", "Go up"), []);
  assert.equal(check("4 quả táo đỏ", "Go up").length, 1);
  assert.equal(check("3 quả táo đỏ", "Move up").length, 1);
  assert.equal(vietnameseChoiceProblems(answer, plan, { translations: [], splits: [] }).length, 2);
});

test("saving drops Vietnamese options that say nothing new", () => {
  assert.deepEqual(withCleanVietnameseChoices({ choices: { A: "Up", B: "Anna" }, choices_vn: { A: "Lên", B: "Anna", C: "Xuống" } }),
    { choices: { A: "Up", B: "Anna" }, choices_vn: { A: "Lên" } });
  assert.deepEqual(withCleanVietnameseChoices({ choices: { A: "Up" }, choices_vn: { A: " " } }), { choices: { A: "Up" } });
});

test("a Vietnamese option is compared and published", () => {
  const question = { text_en: "Which way?", text_vn: "Hướng nào?", image_datas: [], answer: { type: "text_choice", correct: "A", choices: { A: "Up", B: "Down" }, choices_vn: { A: "Lên", B: "Xuống" } } };
  const other = { ...question, answer: { ...question.answer, choices_vn: { A: "Lên", B: "Dưới" } } };
  const same = (_answer: object, value: unknown) => value;
  assert.equal(questionContentDifferences(question as ComparableQuestion, question as ComparableQuestion, same).length, 0);
  assert.equal(questionContentDifferences(question as ComparableQuestion, other as ComparableQuestion, same).length, 1);
  const published = sanitizePublishedQuestion({ question_no: 1, ...question } as never) as { answer: { choices_vn?: unknown } };
  assert.deepEqual(published.answer.choices_vn, { A: "Lên", B: "Xuống" });
});

test("options printed under the Vietnamese question move to their own field", () => {
  const draft = normalizeQuestionDraft({ question_no: 1, text_en: "Which way?", text_vn: "Hướng nào?\nA. Lên\nB. Xuống",
    answer: { type: "multiple", choices: { A: "Up", B: "Down" }, correct: "A" } });
  assert.equal(draft.text_vn, "Hướng nào?");
  assert.deepEqual((draft.answer as { choices_vn?: unknown }).choices_vn, { A: "Lên", B: "Xuống" });
});

test("an AI edit of an English option drops the Vietnamese text that no longer goes with it", () => {
  const record = { question_no: 1, text_en: "Which way?", text_vn: "Hướng nào?", answer: { type: "text_choice", correct: "A", choices: { A: "Up", B: "Down" }, choices_vn: { A: "Lên", B: "Xuống" } } } as unknown as ContestQuizQuestionRecord;
  const edit = (choicesVi: Array<{ key: string; value: string }>) => (applyAiAnswer(record, { correctChoice: "A", correctValue: "", model: "", explanation: { en: "", vi: "" },
    revision: { textEn: "Which way?", textVi: "Hướng nào?", unit: "", choices: [{ key: "B", value: "Left" }], choicesVi } }).answer as { choices_vn: unknown }).choices_vn;
  assert.deepEqual(edit([]), { A: "Lên" });
  assert.deepEqual(edit([{ key: "B", value: "Trái" }]), { A: "Lên", B: "Trái" });
});

test("dynamic code gets the Vietnamese options", async () => {
  const source = `QB.answer.choice(total, all, { otherChoice: '${none}' })`;
  const expected = `QB.answer.choice(total, all, { otherChoice: '${none}', otherChoiceVi: "${noneVi}" })`;
  assert.equal(withOtherChoiceVi(source, { [none]: noneVi }), expected);
  assert.equal(withOtherChoiceVi(expected, { [none]: noneVi }), expected);
  const before = { question_no: 1, text_en: "Which way?", text_vn: "Hướng nào?", answer: { type: "text_choice", correct: "A", choices: { A: "Up", B: "Down" } } } as unknown as ContestQuizQuestionRecord;
  const after = { ...before, answer: { ...before.answer as object, choices_vn: { A: "Lên", B: "Xuống" } } } as unknown as ContestQuizQuestionRecord;
  const fixed = await dynamicWithVietnameseChoices(dynamicStarterFields(before as never), before, after);
  assert.match(fixed.questionGeneratorTs, /choices_vn/);
  assert.match(fixed.questionGeneratorTs, /Xuống/);
});

test("the folder job checks its request and skips questions that are not its own", () => {
  const quiz = { topicId: "seamo-paper-b", quizId: "seamo-2016", title: "2016" };
  assert.equal(parseTranslateChoicesRequest({ title: "SEAMO", route: "/v2", provider: "auto", quizzes: [quiz, quiz] }).quizzes.length, 1);
  assert.throws(() => parseTranslateChoicesRequest({ title: "SEAMO", route: "/v2", provider: "auto", quizzes: [] }));
  const question = { type: "competition-question", id: "q1", text: { en: "Which way?", vi: "Hướng nào?" }, answer: { choices: { A: "Move up", B: "Move down" } } };
  assert.equal(choicesPlanOf(question as never).kind, "ai");
  assert.equal(choicesPlanOf({ ...question, src: "x" } as never).kind, "done");
  assert.equal(keepsEnglishChoices("iklc-main-cadet"), true);
  assert.equal(keepsEnglishChoices("ikmc-cadet"), false);
});
