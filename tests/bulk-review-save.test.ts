import assert from "node:assert/strict";
import test from "node:test";
import { questionSaveErrorMessage, saveQuestionBatch } from "../src/features/topics/domain/question-batch-save";
import { recheckedRows, saveBulkReview } from "../src/features/topics/pages/quiz-manager/bulk-review-save";
import { acceptDynamicOriginForAll } from "../src/features/topics/pages/quiz-manager/origin-mismatch-actions";

const question = (question_no: number, reviewed = false): any =>
  ({ question_no, text_en: "One?", reviewStages: { static: reviewed, dynamic: false } });

/** Saves through the real batch, with question 2 failing to prepare and question 4 failing to write. */
const saveMany = (written: number[]) => (records: any[], onFailure?: (record: any, message: string) => void) => saveQuestionBatch<any, any, any>({
  records, onFailure,
  prepare: async record => { if (record.question_no === 2) throw new Error("Bad code"); return record; },
  write: async record => { if (record.question_no === 4) throw new Error("Disk error"); written.push(record.question_no); return record; },
});

test("a question that cannot be saved does not stop the other reviews and is named with its reason", async () => {
  const questions = [1, 2, 3, 4, 5].map(number => question(number));
  const written: number[] = [];
  const result = await saveBulkReview({ reviewed: questions.map(({ question_no }) => question(question_no, true)),
    skipped: [], staticCount: 5, dynamicCount: 0 }, saveMany(written), questions);
  assert.deepEqual(written, [1, 3, 5]);
  assert.equal(result.staticCount, 3);
  assert.deepEqual(result.skipped.map(({ record, reason }) => [record.question_no, reason]), [[2, "Bad code"], [4, "Disk error"]]);
});

test("a batch without a failure handler still stops at the first failure", async () => {
  await assert.rejects(saveMany([])([question(1), question(4), question(5)]), /Disk error/);
});

test("accepting dynamic for all leaves out only the question that fails", async () => {
  const items = [1, 2, 3].map(number => ({ record: question(number), trulyDynamic: false,
    origin: { question_no: number, text_en: "One?", answer: { type: "text", correct: "1" } } as any }));
  const result = await acceptDynamicOriginForAll({ items, saveMany: saveMany([]) });
  assert.deepEqual(result.saved.map(record => [record.question_no, record.reviewStages?.static]), [[1, true], [3, true]]);
  assert.deepEqual(result.failures.map(({ record, message }) => [record.question_no, message]), [[2, "Bad code"]]);
});

test("schema errors read as one line", () => {
  assert.equal(questionSaveErrorMessage(new Error(
    `Error invoking remote method 'content-v2:question:save': ZodError: ${JSON.stringify([{ path: ["text", "en"], message: "Required" }], null, 2)}`)),
  "text.en: Required");
});

test("a reopened report drops fixed questions and shows current reasons", () => {
  const row = (number: string, reason: string) => ({ key: number, label: `Question ${number}`, reason, questionNo: number });
  const broken = { key: "quiz", label: "Quiz", reason: "Not readable" };
  assert.deepEqual(recheckedRows([row("10", "Old"), row("11", "Old"), broken], [{ record: question(11), reason: "New" }]),
    [row("11", "New"), broken]);
});
