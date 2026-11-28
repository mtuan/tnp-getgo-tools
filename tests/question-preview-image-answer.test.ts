import assert from "node:assert/strict";
import test from "node:test";
import { imageAnswerPreviewValue } from "../src/features/quiz-editor/domain/question-image-answer";

test("legacy raw image answers become renderable data URLs", () => {
  assert.equal(
    imageAnswerPreviewValue("image", "iVBORw0KGgoAAAANSUhEUg=="),
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==",
  );
  assert.equal(
    imageAnswerPreviewValue("image", "/9j/4AAQSkZJRg=="),
    "data:image/jpeg;base64,/9j/4AAQSkZJRg==",
  );
});

test("image answer references stay unchanged and text answers stay text", () => {
  assert.equal(
    imageAnswerPreviewValue("image", "asset:answer-21.png"),
    "asset:answer-21.png",
  );
  assert.equal(
    imageAnswerPreviewValue("input", "iVBORw0KGgoAAAANSUhEUg=="),
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==",
  );
  assert.equal(imageAnswerPreviewValue("input", "asset:answer-21.png"), null);
  assert.equal(imageAnswerPreviewValue("image", "not an image"), null);
});
