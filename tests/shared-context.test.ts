import assert from "node:assert/strict";
import test from "node:test";
import { contentV2QuestionSchema, type ContentV2Question } from "../src/features/topics/domain/content-v2.js";
import {
  contextLetter,
  contextLetters,
  contextReferenceErrors,
  contextUsage,
  formatQuestionRange,
  questionNumberOf,
  withPublishedContexts,
} from "../src/features/topics/domain/shared-context.js";
import { createContentV2QuizPublishPreview } from "../src/features/topics/main/firestore-publishing.js";

const context: ContentV2Question = contentV2QuestionSchema.parse({
  schemaVersion: 2,
  id: "ctx-fifa-2018",
  type: "competition-question",
  kind: "context",
  order: 20.5,
  text: { en: "At the 2018 FIFA world cup… ![table](asset:table.png)", vi: "Tại Giải…" },
  assets: ["asset:flags.png"],
  answer: {},
});

function question(no: number, contextRef?: string): ContentV2Question {
  return contentV2QuestionSchema.parse({
    schemaVersion: 2,
    id: `q${no}`,
    type: "competition-question",
    order: no - 1,
    text: { en: `Question ${no}` },
    answer: { type: "text_choice", choices: { A: "1", B: "2" }, correct: "A" },
    ...(contextRef ? { contextRef } : {}),
  });
}

test("a context question sits between two questions without a number of its own", () => {
  assert.equal(questionNumberOf(context), 21.5);
  assert.deepEqual(["A", "B", "Z", "AA"], [0, 1, 25, 26].map(contextLetter));
  assert.deepEqual([...contextLetters([context, { id: "ctx-2", order: 2.5, kind: "context" }])], [["ctx-2", "A"], ["ctx-fifa-2018", "B"]]);
});

test("which questions use a context is derived from the references, in question order", () => {
  const usage = contextUsage([question(24, "ctx-fifa-2018"), question(22, "ctx-fifa-2018"), question(21), context, question(23, "ctx-fifa-2018")]
    .map(item => ({ ...item, ...(item.type === "competition-question" ? { kind: item.kind, contextRef: item.contextRef } : {}) })));
  assert.deepEqual(usage.get("ctx-fifa-2018"), [22, 23, 24]);
  assert.equal(formatQuestionRange([24, 22, 23]), "22–24");
  assert.equal(formatQuestionRange([22, 24]), "22, 24");
  assert.equal(formatQuestionRange([22]), "22");
});

test("a reference to a missing or non-context question is reported and refused at publish", () => {
  assert.deepEqual(contextReferenceErrors([{ id: "q22", order: 21, contextRef: "ctx-missing" }, { id: "q23", order: 22, contextRef: "q21" }, { id: "q21", order: 20 }]), [
    "Question q22 uses the context question “ctx-missing”, which does not exist.",
    "Question q23 uses “q21” as its context, but that is not a context question.",
  ]);
  assert.throws(() => withPublishedContexts([{ id: "q22", order: 21, contextRef: "ctx-missing" }]), /ctx-missing/);
});

test("published questions leave the context out and carry a copy of it", () => {
  const questions = [question(21), context, question(22, "ctx-fifa-2018"), question(23, "ctx-fifa-2018"), question(24, "ctx-fifa-2018")];
  const preview = createContentV2QuizPublishPreview(
    "itmc-main-grade-2",
    {
      schemaVersion: 2,
      id: "itmc-grade-2-2020-4",
      topicId: "itmc-main-grade-2",
      type: "competition-paper",
      grade: "2",
      round: "main",
      year: "2020",
      title: "Grade 2 Exam 4",
      description: "",
      sharedCode: "",
      supportedLanguages: ["en", "vi"],
      status: "draft",
      order: 3,
    } as never,
    "free",
    questions,
    {},
    [],
    "b".repeat(64),
  );
  const byId = new Map(preview.firestore.questionDocuments.map(document => [String(document.data.id), document.data]));
  assert.deepEqual([...byId.keys()], ["q21", "q22", "q23", "q24"]);
  assert.equal("sharedContexts" in byId.get("q21")!, false);
  assert.deepEqual(byId.get("q23")!.sharedContexts, [{
    id: "ctx-fifa-2018",
    label: "A",
    content: { en: "At the 2018 FIFA world cup… ![table](asset:table.png)", vi: "Tại Giải…", images: ["asset:flags.png"] },
    questionNos: [22, 23, 24],
  }]);
  const code = JSON.parse(String(preview.firestore.quizDocument.data.questionsCode)) as Array<Record<string, unknown>>;
  assert.deepEqual(code.map(item => item.id), ["q21", "q22", "q23", "q24"]);
  assert.deepEqual(code.find(item => item.id === "q24")!.sharedContexts, byId.get("q24")!.sharedContexts);
});

test("a context question is added before a question and cannot be deleted while used", async () => {
  const { promises: fs } = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const repository = await import("../src/features/topics/repository/content-v2-repository.js");
  const { contentV2TopicSchema, contentV2QuizSchema } = await import("../src/features/topics/domain/content-v2.js");
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-context-question-"));
  const topic = contentV2TopicSchema.parse({ schemaVersion: 2, id: "itmc-main-grade-2", type: "competition", title: "ITMC", subject: "math", status: "draft", order: 0 });
  const quiz = contentV2QuizSchema.parse({ schemaVersion: 2, id: "itmc-grade-2-2020-4", topicId: topic.id, type: "competition-paper",
    title: "Grade 2 Exam 4", grade: "2", round: "main", year: "2020" });
  await repository.saveContentV2Topic(root, topic);
  await repository.saveContentV2Quiz(root, topic, quiz);
  await repository.saveContentV2Question(root, topic, quiz, question(21));
  await repository.saveContentV2Question(root, topic, quiz, question(22));

  const created = await repository.createContentV2ContextQuestion(root, topic, quiz, "q22");
  assert.equal(created.id, "ctx-1");
  assert.equal(created.order, 20.5);
  assert.equal(created.type === "competition-question" && created.kind, "context");
  await repository.saveContentV2Question(root, topic, quiz, question(22, "ctx-1"));
  await assert.rejects(repository.assertContextQuestionUnused(root, topic.id, quiz.id, "ctx-1"), /still used by question 22/);
  await repository.saveContentV2Question(root, topic, quiz, question(22));
  await repository.assertContextQuestionUnused(root, topic.id, quiz.id, "ctx-1");
});
