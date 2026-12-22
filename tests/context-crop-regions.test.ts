import assert from "node:assert/strict";
import test from "node:test";
import { printedQuestionBoxes, contextCropRegion, cropShowsPicture, isContextCrop, type Box, type SourcePage } from "../src/features/ai/main/context-crop-regions.js";

const page: SourcePage = { number: 2, width: 600, height: 800, elements: [
  { id: "scan", type: "image", role: "scanned-page", bbox: [0, 0, 600, 800] },
  { id: "title", type: "text", bbox: [90, 95, 400, 115] },
  { id: "comic", type: "image", bbox: [60, 130, 540, 420], asset: "assets/page-002-image-001.png" },
  { id: "question", type: "text", bbox: [60, 440, 300, 455] },
] };
const question: Box = [60, 440, 300, 455];

test("a crop grows to whole elements and ignores the page scan", () => {
  const crop = contextCropRegion({ page: 2, bbox: [120, 122, 890, 520] }, page, [question])!;
  assert.deepEqual(crop, { page: 2, box: [57, 92, 543, 423] });
});

test("a crop does not grow to a background it shares with the questions", () => {
  const behind = { ...page, elements: [...page.elements, { id: "background", type: "drawing", bbox: [50, 90, 550, 560] }] };
  assert.deepEqual(contextCropRegion({ page: 2, bbox: [120, 122, 890, 520] }, behind, []), { page: 2, box: [57, 92, 543, 423] });
});

test("a crop gives up the edge where a question is printed, and is refused when little is left", () => {
  const crop = contextCropRegion({ page: 2, bbox: [100, 110, 900, 575] }, page, [question])!;
  assert.equal(crop.box[3], 439);
  assert.equal(contextCropRegion({ page: 2, bbox: [100, 500, 900, 700] }, page, [[60, 480, 300, 495]]), undefined);
});

test("a speech bubble mapped to a question does not count as the question", () => {
  const text = (id: string, y: number, value: string, on = 2) => ({ id, type: "text", page: on, text: value, bbox: [10, y, 90, y + 10] });
  const boxes = printedQuestionBoxes(6, [text("bubble", 100, "Hi, Tatterhood!"), text("number", 300, "6. Look at picture 4."), text("choice", 320, "A. a small spoon"),
    text("caption", 500, "I will always protect you!")], "Sisters. I will always protect you!");
  assert.deepEqual(boxes.map(item => item.box[1]), [300, 320]);
  // Without a number line, everything not in a context counts.
  assert.equal(printedQuestionBoxes(7, [text("a", 100, "What is it?"), text("b", 120, "A. a dog")], "").length, 2);
});

test("unusable regions are refused", () => {
  assert.equal(contextCropRegion({ page: 2, bbox: [0, 0, 1200, 500] }, page, []), undefined);
  assert.equal(contextCropRegion({ page: 2, bbox: [500, 500, 400, 600] }, page, []), undefined);
  assert.equal(contextCropRegion({ page: 9, bbox: [0, 0, 500, 500] }, undefined, []), undefined);
});

test("pictures inside a crop are recognized", () => {
  const comic = "asset:page-002-image-001.png?size=custom&width=640&height=387";
  const crop = { page: 2, box: [57, 92, 543, 423] as Box };
  assert.equal(cropShowsPicture(comic, [crop], [page]), true);
  assert.equal(cropShowsPicture(comic, [{ ...crop, page: 1 }], [page]), false);
  assert.equal(cropShowsPicture("asset:other.png", [crop], [page]), false);
  assert.equal(isContextCrop("asset:page-002-context-0123456789abcdef.png?size=custom&width=1&height=1"), true);
  assert.equal(isContextCrop(comic), false);
});
