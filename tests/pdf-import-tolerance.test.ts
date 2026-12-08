import assert from "node:assert/strict";
import test from "node:test";
import { collectValidScanRegions, importFeedbackIssues } from "../src/features/ai/main/pdf-import-tolerance.js";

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

test("duplicate scan regions retain the first crop and flag the later draft", () => {
  const first = { number: 1, choices: [""], elementIds: ["scan"], scanFigures: [{ page: 1, bbox: [1, 2, 3, 4], choice: "A" }] };
  const second = { number: 2, choices: [""], elementIds: ["scan"], scanFigures: [{ page: 1, bbox: [1, 2, 3, 4], choice: "A" }] };
  const warnings = new WeakMap<typeof first, string[]>();
  assert.equal(collectValidScanRegions([first, second], [{ id: "scan", page: 1 }], () => false, warnings).length, 1);
  assert.match(warnings.get(second)?.[0] ?? "", /duplicates Q1 A/i);
});
