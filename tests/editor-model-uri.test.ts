import assert from "node:assert/strict";
import test from "node:test";
import { editorModelUri } from "../src/features/quiz-editor/domain/editor-model-uri";

test("creates valid Monaco model URIs for absolute and relative paths", () => {
  assert.equal(
    editorModelUri("/Applications/Developments/GetGo/question.ts"),
    "file:///Applications/Developments/GetGo/question.ts",
  );
  assert.equal(
    editorModelUri("content-v2/topics/math/question.ts"),
    "file:///content-v2/topics/math/question.ts",
  );
  assert.equal(
    editorModelUri("C:\\Projects\\GetGo\\question.ts"),
    "file:///C:/Projects/GetGo/question.ts",
  );
  assert.equal(
    editorModelUri("file:///already-normalized.ts"),
    "file:///already-normalized.ts",
  );
});
