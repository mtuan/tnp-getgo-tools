import assert from "node:assert/strict";
import test from "node:test";
import { contentV2QuestionSchema, type ContentV2Question } from "../src/features/topics/domain/content-v2.js";
import { planContextFix, type ProposedContext } from "../src/features/ai/main/fix-contexts-plan.js";

const question = (number: number, en: string, extra: Record<string, unknown> = {}) => contentV2QuestionSchema.parse({
  schemaVersion: 2, id: `q${number}`, order: number - 1, type: "competition-question", status: "draft",
  text: { en, vi: `VI ${en}` }, assets: [], answer: { type: "input", correct: "1" }, ...extra,
});
const context = (id: string, order: number, en: string, extra: Record<string, unknown> = {}) => contentV2QuestionSchema.parse({
  schemaVersion: 2, id, order, type: "competition-question", kind: "context", status: "draft", text: { en, vi: `VI ${en}` }, assets: [], answer: {}, ...extra,
});
const uses = (...numbers: number[]) => numbers.map(number => ({ questionId: `q${number}`, text_en: `Q${number}`, text_vn: `VI Q${number}` }));
const proposed = (extra: Partial<ProposedContext>): ProposedContext =>
  ({ contextId: "", key: "group", text_en: "Look.", text_vn: "VI Look.", images: [], printedBefore: "", questions: [], ...extra });

// One text-only context for the whole paper; each page's picture sits on its first question.
const pictures: ContentV2Question[] = [context("ctx-look", -0.5, "Look."),
  question(1, "Q1", { contextRef: "ctx-look", assets: ["asset:p1.png?width=5"] }), question(2, "Q2", { contextRef: "ctx-look" }),
  question(3, "Q3", { contextRef: "ctx-look", assets: ["asset:p2.png"] }), question(4, "Q4", { contextRef: "ctx-look" }),
  question(5, "Q5", { contextRef: "ctx-look" })];

test("a picture shared by a page moves to a context of its own, before the page's first question", () => {
  const plan = planContextFix(pictures, { contexts: [
    proposed({ contextId: "ctx-look", images: ["asset:p1.png"], questions: uses(1, 2) }),
    proposed({ key: "Page 2", images: ["asset:p2.png"], questions: uses(3, 4) }),
  ], standalone: ["q5"], notes: [] });
  assert.deepEqual(plan.contexts.map(item => [item.id, item.order, item.assets]),
    [["ctx-look", -0.5, ["asset:p1.png?width=5"]], ["ctx-page-2", 1.5, ["asset:p2.png"]]]);
  plan.contexts.forEach(item => contentV2QuestionSchema.parse(item));
  // q2 keeps its text and its context, so nothing about it is saved again.
  assert.deepEqual(plan.updates.map(({ after }) => [after.id, after.contextRef, after.assets]),
    [["q1", "ctx-look", []], ["q3", "ctx-page-2", []], ["q4", "ctx-page-2", []], ["q5", undefined, []]]);
  assert.deepEqual(plan.updates[0].after.reviewStages, { static: false, dynamic: false });
  // Only the questions that could not see their picture are solved again.
  assert.deepEqual(plan.recheck, ["q2", "q4"]);
  assert.deepEqual(plan.removed, []);
});

test("a context stays where the source prints it, even when the next question uses an earlier context", () => {
  const quiz = [context("ctx-a", -0.5, "Start"), question(1, "Q1", { contextRef: "ctx-a" }), question(2, "Q2", { contextRef: "ctx-a" }),
    context("ctx-b", 1.5, "End"), question(3, "Q3", { contextRef: "ctx-b" })];
  const fix = (printedBefore: string) => planContextFix(quiz, { contexts: [
    proposed({ contextId: "ctx-a", text_en: "Start", text_vn: "VI Start", printedBefore: "q1", questions: uses(1, 2) }),
    proposed({ contextId: "ctx-b", text_en: "End", text_vn: "VI End", printedBefore, questions: uses(3) }),
  ], standalone: [], notes: [] });
  assert.deepEqual(fix("q2").contexts.map(item => [item.id, item.order]), [["ctx-b", 0.5]]);
  assert.deepEqual(fix("q2").updates, []);
  assert.deepEqual(fix("q3").contexts, []);
  // Two contexts printed in a row keep their order.
  assert.deepEqual(fix("q1").contexts.map(item => [item.id, item.order]), [["ctx-b", -0.25]]);
});

test("contexts that are already right are left alone", () => {
  const quiz = [context("ctx-a", -0.5, "Story", { status: "reviewed" }), question(1, "Q1", { contextRef: "ctx-a" }), question(2, "Q2", { contextRef: "ctx-a" })];
  const plan = planContextFix(quiz, { contexts: [proposed({ contextId: "ctx-a", text_en: "Story", text_vn: "VI Story", questions: uses(1, 2) })], standalone: [], notes: [] });
  assert.deepEqual([plan.contexts, plan.updates, plan.removed, plan.recheck], [[], [], [], []]);
});

test("a question only loses text its context holds", () => {
  const quiz = [question(1, "The story of Tom.\nWho ran?"), question(2, "Who won?")];
  const result = (text_en: string) => planContextFix(quiz, { contexts: [proposed({ text_en: "The story of Tom.", text_vn: "", questions: [
    { questionId: "q1", text_en, text_vn: "" }, ...uses(2)] })], standalone: [], notes: [] }).updates.map(({ after }) => after.text.en);
  assert.deepEqual(result("Who ran?"), ["Who ran?", "Who won?"]);
  assert.deepEqual(result("The story of Tom."), ["The story of Tom.\nWho ran?", "Who won?"]);
  assert.deepEqual(result("Who jumped?"), ["The story of Tom.\nWho ran?", "Who won?"]);
});

test("an incomplete answer changes nothing", () => {
  assert.throws(() => planContextFix(pictures, { contexts: [], standalone: ["q1"], notes: [] }), /q2, q3, q4, q5/);
  const withImage = [context("ctx-map", -0.5, "Map", { assets: ["asset:map.png"] }), question(1, "Q1", { contextRef: "ctx-map" })];
  assert.throws(() => planContextFix(withImage, { contexts: [], standalone: ["q1"], notes: [] }), /map\.png/);
});

test("an unused context is removed, and invented pictures and single-question contexts are ignored", () => {
  const plan = planContextFix(pictures.map(item => ({ ...item })), { contexts: [
    proposed({ key: "new", images: ["asset:p1.png", "asset:none.png"], questions: uses(1, 2, 3, 4) }),
    proposed({ key: "alone", questions: uses(5) }),
  ], standalone: [], notes: [] });
  assert.deepEqual(plan.removed.map(item => item.id), ["ctx-look"]);
  assert.deepEqual(plan.updates.find(({ after }) => after.id === "q3")?.after.assets, ["asset:p2.png"]);
  assert.match(plan.notes.join(" "), /none\.png.*Ignored context alone/);
});
