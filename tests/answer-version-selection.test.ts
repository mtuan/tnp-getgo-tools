import assert from "node:assert/strict";
import test from "node:test";
import type { AnswerCheckEntry, AnswerVersionView } from "../src/features/ai/domain/answer-checks.js";
import { answerVersionChoices, comparedVersions } from "../src/features/ai/domain/answer-version-selection.js";

/** `current` is the saved answer; the other versions say whether they have it, as the store does. */
const entry = (current: string, ...versions: Array<[id: string, kind: "check" | "previous", number: number, answer: string]>): AnswerCheckEntry => {
  const view = (id: string, kind: AnswerVersionView["kind"], number: number, answer: string): AnswerVersionView => ({ id, kind, number, answer,
    explanation: { en: `why ${answer}`, vi: "" }, agrees: answer === current, applicable: false, outdated: false });
  return { questionId: "q1", needsReview: true, suggestion: false, versions: [view("current", "current", 0, current), ...versions.map(version => view(...version))] };
};
const compare = (value: AnswerCheckEntry, picked?: { previous?: string; latest?: string }) => {
  const { previous, latest } = comparedVersions(answerVersionChoices(value), picked);
  return [previous?.id, latest?.id];
};

test("the version in use is marked on its check and listed on its own only when no check holds it", () => {
  const replaced = answerVersionChoices(entry("15", ["c1", "check", 1, "15"], ["c1-previous", "previous", 1, "7"]));
  assert.deepEqual(replaced.map(choice => [choice.id, choice.inUse]), [["c1", true], ["c1-previous", false]]);
  const edited = answerVersionChoices(entry("8", ["c1", "check", 1, "15"], ["c1-previous", "previous", 1, "7"]));
  assert.deepEqual(edited.map(choice => [choice.id, choice.inUse]), [["current", true], ["c1", false], ["c1-previous", false]]);
});

test("the same answer with another explanation is not the version in use", () => {
  const value = entry("7", ["c1", "check", 1, "7"]);
  value.versions[1].explanation = { en: "another way", vi: "" };
  assert.deepEqual(answerVersionChoices(value).map(choice => [choice.id, choice.inUse]), [["current", true], ["c1", false]]);
});

test("the newest check is compared with the version it replaced, listed once", () => {
  const value = entry("16", ["c1", "check", 1, "15"], ["c1-previous", "previous", 1, "7"], ["c2", "check", 2, "16"], ["c2-previous", "previous", 2, "15"]);
  assert.deepEqual(answerVersionChoices(value).map(choice => choice.id), ["c2", "c1", "c1-previous"]);
  assert.deepEqual(compare(value), ["c1", "c2"]);
  assert.deepEqual(compare(entry("15", ["c1", "check", 1, "15"], ["c1-previous", "previous", 1, "7"])), ["c1-previous", "c1"]);
});

test("a check that replaced nothing is compared with the version in use", () => {
  assert.deepEqual(compare(entry("7", ["c1", "check", 1, "15"])), ["current", "c1"]);
  const later = [["c1", "check", 1, "2020"], ["c1-previous", "previous", 1, "13"], ["c2", "check", 2, "4039"]] as const;
  assert.deepEqual(compare(entry("2020", ...later.map(item => [...item] as [string, "check" | "previous", number, string]))), ["c1", "c2"]);
  // Applying the newest check keeps the same two versions side by side.
  assert.deepEqual(compare(entry("4039", ...later.map(item => [...item] as [string, "check" | "previous", number, string]))), ["c1", "c2"]);
  assert.deepEqual(compare(entry("7", ["c1", "check", 1, "7"])), [undefined, "c1"]);
});

test("picked versions are shown, and one that is gone falls back to the default", () => {
  const value = entry("16", ["c1", "check", 1, "15"], ["c1-previous", "previous", 1, "7"], ["c2", "check", 2, "16"]);
  assert.deepEqual(compare(value, { previous: "c1-previous", latest: "c1" }), ["c1-previous", "c1"]);
  assert.deepEqual(compare(value, { previous: "current", latest: "c2" }), ["c1", "c2"]);
});

test("the version in use shows the saved wording and keeps the AI's own beside it", () => {
  const value = entry("11, 12", ["c1", "check", 1, "a) 11; b) 12"], ["c1-previous", "previous", 1, "11, 12"]);
  value.versions[0].explanation = value.versions[1].explanation;
  value.versions[1].agrees = true;
  value.versions[2].explanation = { en: "the old way", vi: "" };
  assert.deepEqual(answerVersionChoices(value).map(({ id, inUse, answer, written }) => [id, inUse, answer, written]),
    [["c1", true, "11, 12", "a) 11; b) 12"], ["c1-previous", false, "11, 12", undefined]]);
});

test("only the newest of several matching versions is in use, and another answer never is", () => {
  const value = entry("7", ["c1", "check", 1, "7"], ["c2", "check", 2, "7"], ["c3", "check", 3, "8"]);
  value.versions[3].explanation = value.versions[0].explanation;
  assert.deepEqual(answerVersionChoices(value).map(({ id, inUse, written }) => [id, inUse, written]),
    [["c3", false, undefined], ["c2", true, undefined], ["c1", false, undefined]]);
});
