import assert from "node:assert/strict";
import test from "node:test";
import { gradesLabel, v3FolderRows, v3RowGrades, v3QuizReviewSummary } from "../src/features/topics/domain/v3-folder-rows.js";

const snapshot = {
  contentV2: {
    topics: [
      { id: "ecolier", title: "Ecolier", description: "", filePath: "/repo/content-v3/IKMC/ecolier/topic.json" },
      { id: "junior", title: "Junior", description: "", filePath: "/repo/content-v3/IKMC/advanced/junior/topic.json" },
    ],
    quizzes: [
      { id: "2009", topicId: "ecolier", title: "2009", description: "", questionCount: 24 },
    ],
  },
  quizzes: [
    { id: "2009", contest: "ecolier", title: "2009", questionCount: 24 },
  ],
} as any;

test("V3 folder rows contain only immediate child folders and topics", () => {
  assert.deepEqual(
    v3FolderRows(snapshot, "").map(row => [row.kind, row.path]),
    [["folder", "IKMC"]],
  );
  assert.deepEqual(
    v3FolderRows(snapshot, "IKMC").map(row => [row.kind, row.path]),
    [["folder", "IKMC/advanced"], ["topic", "IKMC/ecolier"]],
  );
});

test("V3 topic rows include their quizzes without leaking descendants", () => {
  assert.deepEqual(
    v3FolderRows(snapshot, "IKMC/ecolier").map(row => [row.kind, row.title]),
    [["quiz", "2009"]],
  );
  assert.deepEqual(
    v3FolderRows(snapshot, "IKMC/advanced").map(row => [row.kind, row.path]),
    [["topic", "IKMC/advanced/junior"]],
  );
});

test("V3 topic rows remain visible while the derived manager quiz list refreshes", () => {
  const refreshing = { ...snapshot, quizzes: [] } as any;
  assert.deepEqual(
    v3FolderRows(refreshing, "IKMC/ecolier").map(row => [row.kind, row.title]),
    [["quiz", "2009"]],
  );
});

test("V3 folder table keeps one review column with static, dynamic, and total counts", async () => {
  const source = await import("node:fs/promises").then(fs => fs.readFile(
    new URL("../src/features/topics/pages/quiz-manager/V3FolderContentsTable.tsx", import.meta.url),
    "utf8",
  ));
  assert.match(source, /key: "review"/);
  assert.doesNotMatch(source, /<ui\.StatusBadge/);
  assert.match(source, /key: "review"[^\n]+align: "right"/);
  assert.match(source, /reviewed > 0 \? "warning" : "danger"/);
  assert.match(source, /reviewCountTone\(counts\.static, counts\.total\)/);
  assert.match(source, /reviewCountTone\(counts\.dynamic, counts\.total\)/);
});

test("V3 review count colors use concrete light and dark theme values", async () => {
  const styles = await import("node:fs/promises").then(fs => fs.readFile(
    new URL("../src/renderer/styles.css", import.meta.url),
    "utf8",
  ));
  assert.match(styles, /\.v3-review-counts \.is-danger\s*\{\s*color: #b91c1c;/);
  assert.match(styles, /\.v3-review-counts \.is-warning\s*\{\s*color: #b45309;/);
  assert.match(styles, /\.v3-review-counts \.is-success\s*\{\s*color: #047857;/);
  assert.match(styles, /@media \(prefers-color-scheme: dark\)[\s\S]*\.v3-review-counts \.is-success\s*\{\s*color: #a7f3d0;/);
});

test("V3 folder rows total items and review counts across nested topics", () => {
  const counted = {
    ...snapshot,
    contentV2: {
      ...snapshot.contentV2,
      topics: [
        { ...snapshot.contentV2.topics[0], quizCount: 2, questionCount: 48, staticReviewedQuestionCount: 30, dynamicReviewedQuestionCount: 10 },
        { ...snapshot.contentV2.topics[1], quizCount: 1, questionCount: 24, staticReviewedQuestionCount: 24, dynamicReviewedQuestionCount: 0 },
      ],
    },
  } as any;
  assert.deepEqual(v3FolderRows(counted, "")[0]?.folderTotals, {
    quizCount: 3, questionCount: 72, staticReviewedQuestionCount: 54, dynamicReviewedQuestionCount: 10,
  });
  assert.deepEqual(v3FolderRows(counted, "IKMC").find(row => row.kind === "folder")?.folderTotals, {
    quizCount: 1, questionCount: 24, staticReviewedQuestionCount: 24, dynamicReviewedQuestionCount: 0,
  });
});

test("V3 folder totals leave question counts unknown until every nested topic is loaded", () => {
  const shallow = {
    ...snapshot,
    contentV2: {
      ...snapshot.contentV2,
      topics: [
        { ...snapshot.contentV2.topics[0], quizCount: 2, questionCount: 48, staticReviewedQuestionCount: 30, dynamicReviewedQuestionCount: 10 },
        { ...snapshot.contentV2.topics[1], quizCount: 1 },
      ],
    },
  } as any;
  assert.deepEqual(v3FolderRows(shallow, "")[0]?.folderTotals, {
    quizCount: 3, questionCount: undefined, staticReviewedQuestionCount: undefined, dynamicReviewedQuestionCount: undefined,
  });
});

test("V3 folder rows put the most recently opened or edited items first", async () => {
  const { orderV3FolderRowsByRecent } = await import("../src/features/topics/domain/v3-folder-rows.js");
  const activity = { version: 1 as const, topics: { junior: 200 }, quizzes: {}, questions: {} };
  assert.deepEqual(
    orderV3FolderRowsByRecent(v3FolderRows(snapshot, "IKMC"), snapshot, activity).map(row => row.path),
    ["IKMC/advanced", "IKMC/ecolier"],
  );
  const ecolierFirst = { ...activity, topics: { junior: 100, ecolier: 300 } };
  assert.deepEqual(
    orderV3FolderRowsByRecent(v3FolderRows(snapshot, "IKMC"), snapshot, ecolierFirst).map(row => row.path),
    ["IKMC/ecolier", "IKMC/advanced"],
  );
  const withQuizzes = {
    ...snapshot,
    contentV2: { ...snapshot.contentV2, quizzes: [...snapshot.contentV2.quizzes, { id: "2010", topicId: "ecolier", title: "2010", description: "" }] },
  };
  assert.deepEqual(
    orderV3FolderRowsByRecent(v3FolderRows(withQuizzes, "IKMC/ecolier"), withQuizzes, { ...activity, quizzes: { "ecolier/2010": 50 } }).map(row => row.title),
    ["2010", "2009"],
  );
});

test("quiz review summary counts a quiz as reviewed only when every question is static and dynamic reviewed", () => {
  const quiz = (questionCount: number, staticReviewed: number, dynamicReviewed: number) =>
    ({ questionCount, reviewedQuestionCount: 0, staticReviewedQuestionCount: staticReviewed, dynamicReviewedQuestionCount: dynamicReviewed }) as never;
  assert.deepEqual(v3QuizReviewSummary([quiz(30, 30, 30), quiz(30, 30, 12), quiz(0, 0, 0)]), {
    questionCount: 60, staticReviewedQuestionCount: 60, dynamicReviewedQuestionCount: 42, quizCount: 3, reviewedQuizCount: 1,
  });
});

test("shows the grades a topic, its quizzes and a folder of topics are for", () => {
  assert.equal(gradesLabel([4, 3]), "3–4");
  assert.equal(gradesLabel([1, 2, 5]), "1–2, 5");
  assert.equal(gradesLabel([]), "");
  const topics = [
    { id: "paper-b", grades: [3, 4], filePath: "/repo/content-v3/SEAMO/SEAMO X/paper-b/topic.json" },
    { id: "paper-c", grades: [5, 6], filePath: "/repo/content-v3/SEAMO/SEAMO X/paper-c/topic.json" },
  ] as never[];
  assert.deepEqual(v3RowGrades({ kind: "quiz", path: "q", title: "", description: "", contentQuiz: { topicId: "paper-b" } } as never, topics), [3, 4]);
  assert.equal(gradesLabel(v3RowGrades({ kind: "folder", path: "SEAMO/SEAMO X", title: "", description: "" }, topics)), "3–6");
});

test("shows a folder with its own information as a folder named by it, not as a topic", () => {
  const topic = (id: string, file: string, quizCount: number, title = id) => ({ id, title, description: "", grades: [], quizCount, filePath: `/repo/content-v3/${file}` });
  const seamo = { contentV2: { topics: [
    topic("seamo-x", "SEAMO/SEAMO X/manifest.json", 0, "International Round"),
    topic("seamo-main-x-paper-b", "SEAMO/SEAMO X/seamo-main-x-paper-b/topic.json", 3),
    topic("seamo-main-paper-a", "SEAMO/National Round/seamo-main-paper-a/topic.json", 8),
  ], quizzes: [] }, quizzes: [] } as never;
  const rows = v3FolderRows(seamo, "SEAMO");
  assert.deepEqual(rows.map(row => [row.kind, row.title, row.folderTotals?.quizCount]), [["folder", "International Round", 3], ["folder", "National Round", 8]]);
});
