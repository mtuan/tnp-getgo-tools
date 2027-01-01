import assert from "node:assert/strict";
import test from "node:test";
import { restoredPage } from "../src/features/topics/pages/quiz-manager/shared";

const topic = (id: string, folder: string) => ({ id, filePath: `/repo/content-v3/${folder}/manifest.json` });
const quiz = (id: string, contest: string) => ({ id, key: `${contest}/${id}`, contest, type: "contest" });
const snapshot = {
  contests: [{ id: "maths" }, { id: "group-1" }],
  quizzes: [quiz("quiz-1", "maths"), quiz("de-1", "group-1")],
  contentV2: { questions: [], topics: [topic("maths", "MATHX-VN/maths"), topic("group-1", "MATHX-VN/maths/quizzes/group-1")] },
} as never;
const open = (route: string) => restoredPage(snapshot, route, "topics", "v2", "v3");

test("a quiz inside a group opens at the question its link names", () => {
  const opened = open("/topics/MATHX-VN/maths/quizzes/group-1/quizzes/de-1?tab=static&question=3");
  assert.equal(opened.page.kind === "quiz" && opened.page.quiz.key, "group-1/de-1");
  assert.equal(opened.reviewQuestionNo, "3");
});

test("a group route opens the group, and a quiz beside it still opens", () => {
  assert.deepEqual(open("/topics/MATHX-VN/maths/quizzes/group-1").page, { kind: "contest", contest: "group-1" });
  const beside = open("/topics/MATHX-VN/maths/quizzes/quiz-1?tab=static");
  assert.equal(beside.page.kind === "quiz" && beside.page.quiz.key, "maths/quiz-1");
});
