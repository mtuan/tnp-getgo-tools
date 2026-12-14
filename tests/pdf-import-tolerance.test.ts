import assert from "node:assert/strict";
import test from "node:test";
import { collectValidScanRegions, importFeedbackIssues, pdfTranscriptionMatches } from "../src/features/ai/main/pdf-import-tolerance.js";

test("PDF transcription rejects a neighboring paper, wrong number, and reordered choices", () => {
  const source = "1) Which number replaces ▲?\nA) 2 B) 3 C) 4";
  assert.equal(pdfTranscriptionMatches("Which number replaces ▲?", ["2", "3", "4"], source, 1), true);
  assert.equal(pdfTranscriptionMatches("When does Bernd finish painting?", ["2", "3", "4"], source, 1), false);
  assert.equal(pdfTranscriptionMatches("Which number replaces ▲?", ["2", "3", "4"], source, 11), false);
  assert.equal(pdfTranscriptionMatches("Which number replaces ▲?", ["3", "2", "4"], source, 1), false);
});

test("invalid scan mappings become review warnings instead of fatal regions", () => {
  const row = { number: 13, choices: ["", ""], elementIds: ["scan-page-1"], scanFigures: [
    { page: 1, bbox: [10, 20, 30, 40], choice: "A" },
    { page: 1, bbox: [10, 20], choice: "B" },
  ] };
  const warnings = new WeakMap<typeof row, string[]>();
  const regions = collectValidScanRegions([row], [{ id: "scan-page-1", page: 1 }], () => false, warnings);
  assert.deepEqual(regions, [{ page: 1, bbox: [10, 20, 30, 40], choice: "A", key: "q13-scan-0" }]);
  assert.match(warnings.get(row)?.[0] ?? "", /saved without that crop/i);
  assert.deepEqual(importFeedbackIssues(warnings.get(row) ?? [], ""), ["missing-image", "wrong-question", "wrong-answer"]);
});

test("a split fraction must match the printed choice and nearby numerator", () => {
  const elements = [
    { text: "1", bbox: [88, 209, 109, 230], page: 3 },
    { text: "A) 3", bbox: [71, 216, 95, 239], page: 3 },
    { text: "5", bbox: [151, 209, 172, 230], page: 3 },
  ];
  const body = "What fraction is grey?";
  const source = `18) ${body}\n1\n5\nA) 3`;
  assert.equal(pdfTranscriptionMatches(body, ["1/3"], source, 18, elements), true);
  assert.equal(pdfTranscriptionMatches(body, ["5/3"], source, 18, elements), false);
});

test("duplicate scan regions retain the first crop and flag the later draft", () => {
  const first = { number: 1, choices: [""], elementIds: ["scan"], scanFigures: [{ page: 1, bbox: [1, 2, 3, 4], choice: "A" }] };
  const second = { number: 2, choices: [""], elementIds: ["scan"], scanFigures: [{ page: 1, bbox: [1, 2, 3, 4], choice: "A" }] };
  const warnings = new WeakMap<typeof first, string[]>();
  assert.equal(collectValidScanRegions([first, second], [{ id: "scan", page: 1 }], () => false, warnings).length, 1);
  assert.match(warnings.get(second)?.[0] ?? "", /duplicates Q1 A/i);
});
