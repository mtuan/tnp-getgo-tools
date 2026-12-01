import assert from "node:assert/strict";
import test from "node:test";
import { normalizedSourceImageCrop, sourceImageDisplaySize } from "../src/features/ai/domain/source-image-crop.js";

test("converts normalized extracted-image crops to bounded pixel rectangles", () => {
  assert.deepEqual(
    normalizedSourceImageCrop([0, 0, 500, 1000], { width: 118, height: 55 }),
    { x: 0, y: 0, width: 59, height: 55 },
  );
  assert.deepEqual(
    normalizedSourceImageCrop([500, 0, 1000, 1000], { width: 118, height: 55 }),
    { x: 59, y: 0, width: 59, height: 55 },
  );
});

test("rejects invalid normalized extracted-image crops", () => {
  assert.throws(() => normalizedSourceImageCrop([], { width: 118, height: 55 }), /four finite/);
  assert.throws(() => normalizedSourceImageCrop([-1, 0, 500, 1000], { width: 118, height: 55 }), /0–1000/);
  assert.throws(() => normalizedSourceImageCrop([500, 0, 500, 1000], { width: 118, height: 55 }), /0–1000/);
});

test("normalizes extracted bitmap dimensions to the PDF display bounds", () => {
  assert.deepEqual(sourceImageDisplaySize({ width: 221, height: 350 }, [258, 335.88, 353.28, 447.48]), {
    width: 299,
    height: 350,
  });
  assert.deepEqual(sourceImageDisplaySize({ width: 221, height: 350 }, [0, 0, 221, 350]), {
    width: 221,
    height: 350,
  });
});
