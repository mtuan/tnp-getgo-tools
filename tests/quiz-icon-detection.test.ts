import assert from "node:assert/strict";
import test from "node:test";
import { detectQuizIconParts, dominantTheme, planQuizIcon } from "../src/features/topics/domain/quiz-icon-detection";

test("detects year, country and region from the title, then the quiz ID", () => {
  assert.deepEqual(detectQuizIconParts("Benjamin 2016 Canada", "ikmc-benjamin-2016-1763"), { year: "2016", flag: "CA" });
  assert.deepEqual(detectQuizIconParts("Benjamin Canada 2015", "x"), { year: "2015", flag: "CA" });
  assert.deepEqual(detectQuizIconParts("Benjamin 2005 Inter", "x"), { year: "2005", region: "Inter" });
  assert.deepEqual(detectQuizIconParts("PreEcolier 2013 KSF", "ikmc-pre-ecolier-2013-17626"), { year: "2013", region: "Inter" });
  assert.deepEqual(detectQuizIconParts("Benjamin 2009", "ikmc-benjamin-2009-euro"), { year: "2009", flag: "EU", region: "Euro" });
  assert.deepEqual(detectQuizIconParts("Ecolier USA 2019", "x"), { year: "2019", flag: "US" });
  assert.deepEqual(detectQuizIconParts("Mock Singapore 2020", "x"), { year: "2020", flag: "SG" });
  assert.deepEqual(detectQuizIconParts("Benjamin 2023", "ikmc-benjamin-2023"), { year: "2023" });
  assert.deepEqual(detectQuizIconParts("Paper A", "paper-a"), {});
  assert.deepEqual(detectQuizIconParts("Lesson 15: other operations", "lesson-15"), {});
});

test("uses the most common theme in a folder", () => {
  assert.equal(dominantTheme([{ type: "text", text: "2016", theme: "amber" }, "text:blue:2017", { type: "text", text: "2018", theme: "amber" }, "asset:x.png"]), "amber");
  assert.equal(dominantTheme(["asset:x.png"]), undefined);
});

test("keeps the theme of an existing icon and replaces its badges", () => {
  const plan = planQuizIcon({ type: "text", text: "2016", theme: "blue", region: "Old" }, { year: "2016", flag: "CA" }, "amber");
  assert.deepEqual(plan, { action: "set", icon: { type: "text", text: "2016", theme: "blue", flag: "CA" }, changed: true });
});

test("gives a quiz without an icon the folder theme, and leaves other icons alone", () => {
  assert.deepEqual(planQuizIcon(undefined, { year: "2023" }, "amber"), { action: "set", icon: { type: "text", text: "2023", theme: "amber" }, changed: true });
  assert.deepEqual(planQuizIcon({ type: "text", text: "2023", theme: "amber" }, { year: "2023" }, "amber"), { action: "set", icon: { type: "text", text: "2023", theme: "amber" }, changed: false });
  assert.equal(planQuizIcon("asset:cover.png", { year: "2023" }, "amber").action, "skip");
  assert.equal(planQuizIcon(undefined, {}, "amber").action, "skip");
});
