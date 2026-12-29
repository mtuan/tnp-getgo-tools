import assert from "node:assert/strict";
import test from "node:test";
import { pdfTranscriptionMatches } from "../src/features/ai/main/pdf-import-tolerance.js";
import { maxPagePictures, pagesToPicture, textMismatchWarning } from "../src/features/ai/main/pdf-page-pictures.js";

const page = (number: number, role?: string) => ({ number, elements: [{ role }] });

test("digital pages are shown to the AI, scans and other sections are not added again", () => {
  assert.deepEqual(pagesToPicture([page(1), page(2, "scanned-page"), page(3)]), { shown: [1, 3], left: [] });
  assert.deepEqual(pagesToPicture([page(1), page(2), page(3)], [2, 3]).shown, [2, 3]);
  const long = pagesToPicture(Array.from({ length: maxPagePictures + 2 }, (_, index) => page(index + 1)));
  assert.deepEqual([long.shown.length, long.left], [maxPagePictures, [maxPagePictures + 1, maxPagePictures + 2]]);
});

test("a question read from the page is flagged when the PDF stores other characters", () => {
  assert.equal(pdfTranscriptionMatches("Find the area of ABCD.", [], "20. Find the area of -./0.", 20), false);
  assert.equal(pdfTranscriptionMatches("Find the area of ABCD.", [], "20. Find the area of ABCD.", 20), true);
  assert.match(textMismatchWarning(" -./0 is printed\n as ABCD. ") ?? "", /^Source transcription needs review: .*\(-\.\/0 is printed as ABCD\)\.$/);
  assert.equal(textMismatchWarning("  "), undefined);
});
