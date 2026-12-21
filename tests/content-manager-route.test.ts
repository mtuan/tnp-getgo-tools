import assert from "node:assert/strict";
import test from "node:test";
import { topicIdFromManagerRoute } from "../src/features/topics/domain/content-manager-route.js";

test("content manager root routes load the overview without inventing a topic ID", () => {
  assert.equal(topicIdFromManagerRoute("/topics"), undefined);
  assert.equal(topicIdFromManagerRoute("/topics/"), undefined);
  assert.equal(topicIdFromManagerRoute("/topics/folders"), undefined);
  assert.equal(topicIdFromManagerRoute("/topics/folders/"), undefined);
});

test("content manager detail routes preserve topic and nested V3 paths", () => {
  assert.equal(topicIdFromManagerRoute("/topics/ikmc-main-ecolier"), "ikmc-main-ecolier");
  assert.equal(
    topicIdFromManagerRoute("/topics/IKMC/ikmc-main-benjamin/quizzes/quiz-2007"),
    "IKMC/ikmc-main-benjamin",
  );
  assert.equal(
    topicIdFromManagerRoute("/topics/SEAMO/National%20Round/seamo-main-paper-a/quizzes/a-2023"),
    "SEAMO/National Round/seamo-main-paper-a",
  );
});
