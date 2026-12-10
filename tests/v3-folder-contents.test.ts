import assert from "node:assert/strict";
import test from "node:test";
import { v3FolderRows } from "../src/features/topics/domain/v3-folder-rows.js";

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
