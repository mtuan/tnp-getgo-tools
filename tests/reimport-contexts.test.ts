import assert from "node:assert/strict";
import test from "node:test";
import { competitionQuestionV2Schema, type CompetitionQuestionV2 } from "../src/features/topics/domain/content-v2.js";
import { planReimport } from "../src/features/ai/main/reimport-contexts.js";

const base = { schemaVersion: 2, type: "competition-question", status: "draft", assets: [] };
const q = (number: number, contextRef?: string, extra: object = {}) => competitionQuestionV2Schema.parse({ ...base, id: `q${number}`, order: number - 1,
  text: { en: `Q${number}` }, answer: { type: "input", correct: "" }, ...(contextRef ? { contextRef } : {}), ...extra });
const ctx = (id: string, order: number, en: string, extra: object = {}) => competitionQuestionV2Schema.parse({ ...base, id, order, kind: "context", text: { en }, answer: {}, ...extra });
const reviewed = { reviewStages: { static: true, dynamic: false } };
const crop = { text: { en: "" }, assets: ["asset:page-001-context-0123456789abcdef.png"] };
const locked = (question: CompetitionQuestionV2) => question.reviewStages?.static ?? false;
const refs = (plan: ReturnType<typeof planReimport>) => [...plan.write.values()].filter(item => /^q/.test(item.id)).map(item => `${item.id}>${item.contextRef ?? ""}`).join(" ");

test("a context found again under another name updates the saved one instead of adding a second", () => {
  const plan = planReimport([ctx("ctx-old", -0.5, "Story"), q(1, "ctx-old"), q(2, "ctx-old")],
    [ctx("ctx-new", -0.5, "", { ...crop, transcript: { en: "Story" } }), q(1, "ctx-new"), q(2, "ctx-new")], locked);
  assert.equal(refs(plan), "q1>ctx-old q2>ctx-old");
  assert.deepEqual(plan.write.get("ctx-old")!.assets, crop.assets);
  assert.equal(plan.write.has("ctx-new"), false);
  assert.deepEqual([plan.removed, plan.contextIds.get("ctx-new")], [[], "ctx-old"]);
});

test("one context split into several replaces it, and a different context never takes its ID", () => {
  const plan = planReimport([ctx("ctx-a", -0.5, "Look."), q(1, "ctx-a"), q(2, "ctx-a"), q(3, "ctx-a"), q(4, "ctx-a", reviewed)],
    [ctx("ctx-a", 0.5, "Second"), ctx("ctx-b", -0.5, "First"), q(1, "ctx-b"), q(2, "ctx-a"), q(3), q(4)], locked);
  // The reviewed q4 still uses the old one, so it stays under its ID.
  assert.equal(refs(plan), "q1>ctx-b q2>ctx-a-2 q3>");
  assert.deepEqual([plan.write.get("ctx-a")!.text.en, plan.removed, plan.kept], ["Look.", [], ["q4"]]);
  const open = planReimport([ctx("ctx-a", -0.5, "Look."), q(1, "ctx-a"), q(2, "ctx-a"), q(3, "ctx-a")],
    [ctx("ctx-b", -0.5, "First"), ctx("ctx-c", 1.5, "Second"), q(1, "ctx-b"), q(2), q(3, "ctx-c")], locked);
  assert.deepEqual([refs(open), open.removed], ["q1>ctx-b q2> q3>ctx-c", ["ctx-a"]]);
});

test("a context the new import misses is kept with its questions", () => {
  const plan = planReimport([ctx("ctx-a", -0.5, "Story"), q(1, "ctx-a"), q(2, "ctx-a"), q(3)], [q(1), q(2), q(3)], locked);
  assert.equal(refs(plan), "q1>ctx-a q2>ctx-a q3>");
  assert.deepEqual(plan.removed, []);
  assert.match(plan.notes.join(" "), /did not find context ctx-a/);
});

test("a saved link the new import leaves out stays with its context", () => {
  const plan = planReimport([ctx("ctx-a", -0.5, "Story"), q(1, "ctx-a"), q(2, "ctx-a"), q(3, "ctx-a")],
    [ctx("ctx-a", -0.5, "Story"), q(1, "ctx-a"), q(2, "ctx-a"), q(3)], locked);
  assert.equal(refs(plan), "q1>ctx-a q2>ctx-a q3>ctx-a");
});

test("a reviewed context keeps its content and moves only when a question would come before it", () => {
  const plan = planReimport([ctx("ctx-a", 1.5, "Story", reviewed), q(1), q(2), q(3, "ctx-a"), q(4, "ctx-a")],
    [ctx("ctx-x", 0.5, "Story"), q(1), q(2, "ctx-x"), q(3, "ctx-x"), q(4, "ctx-x")], locked);
  assert.deepEqual([plan.write.get("ctx-a")!.order, plan.write.get("ctx-a")!.text.en, refs(plan)], [0.5, "Story", "q1> q2>ctx-a q3>ctx-a q4>ctx-a"]);
});

test("a new context that only reviewed questions would use is reported, not added", () => {
  const plan = planReimport([q(1, undefined, reviewed), q(2)], [ctx("ctx-a", -0.5, "Story"), q(1, "ctx-a"), q(2)], locked);
  assert.equal(plan.write.has("ctx-a"), false);
  assert.match(plan.notes.join(" "), /reviewed questions/);
});
