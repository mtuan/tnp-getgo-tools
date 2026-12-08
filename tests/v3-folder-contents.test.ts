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
