import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { topicSlug, uniqueTopicId } from "../src/features/topics/domain/v3-topic-id";

test("V3 topic IDs are generated from names and avoid existing IDs", () => {
  assert.equal(topicSlug("IKMC Benjamin"), "ikmc-benjamin");
  assert.equal(topicSlug("Đề Toán lớp 3"), "de-toan-lop-3");
  assert.equal(topicSlug("2026"), "topic-2026");
  assert.equal(uniqueTopicId("IKMC", new Set(["ikmc", "ikmc-2"])), "ikmc-3");
});

test("V3 topic creation uses only the reduced topic fields", () => {
  const source = readFileSync(new URL("../src/features/topics/components/V3TopicCreateDialog.tsx", import.meta.url), "utf8");
  assert.match(source, /name: "name"[\s\S]*required: true/);
  assert.match(source, /name: "description"/);
  assert.match(source, /name: "subjects"/);
  assert.match(source, /name: "grades"/);
  assert.doesNotMatch(source, /name: "id"|name: "icon"|name: "supportedLanguages"|name: "rounds"/);
});
