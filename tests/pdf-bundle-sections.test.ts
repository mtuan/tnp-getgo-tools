import assert from "node:assert/strict";
import test from "node:test";
import { detectPdfBundleSections, selectPdfBundleSection } from "../src/features/ai/domain/pdf-bundle-sections.js";

test("bundled competition papers retain every repeated question sequence by section", () => {
  const sections = detectPdfBundleSections([
    { number: 1, text: "NIPPER N1. One N2. Two" }, { number: 2, text: "N3. Three" },
    { number: 9, text: "BENJAMIN B1. One B2. Two" }, { number: 10, text: "B3. Three" },
    { number: 25, text: "Answers N 1 B 1" },
  ]);
  assert.deepEqual(sections.map(section => [section.id, section.pages, section.questionNumbers]), [
    ["nipper", [1, 2], [1, 2, 3]], ["benjamin", [9, 10], [1, 2, 3]],
  ]);
  assert.equal(selectPdfBundleSection(sections, "ikmc-main-benjamin", "")?.prefix, "B");
  assert.equal(selectPdfBundleSection(sections, "ikmc-main-pre-ecolier", "")?.prefix, "N");
});

test("a stray letter-number label in question text is not a bundle section", () => {
  assert.deepEqual(detectPdfBundleSections([
    { number: 1, text: "1. First question\n2. Second" }, { number: 3, text: "14. The points A, B, C14. are..." },
  ]), []);
});
