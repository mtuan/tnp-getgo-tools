import assert from "node:assert/strict"
import test from "node:test"
import { questionContainsImages } from "../src/features/quiz-editor/domain/question-images.js"
import { imageAssetLabel, imageAssetPath, imageAssetReference, parseImageAssetReference, stripQuestionAssetDimensions, withImageAssetLabel } from "../src/shared/domain/image-asset-reference.js"

test("detects image data in questions and nested answers", () => {
  assert.equal(questionContainsImages({ image_datas: ["asset:question-2.png"], answer: {} }), true)
  assert.equal(questionContainsImages({ answer: { type: "image_choice", choices: { A: "asset:answer-A.png" } } }), true)
  assert.equal(questionContainsImages({ answer: { choices: { A: "data:image/png;base64,abc" } } }), true)
  assert.equal(questionContainsImages({ image_datas: [], answer: { type: "text_choice", choices: { A: "A plain answer" } } }), false)
})

test("authoring data stores asset paths without build-time dimensions", () => {
  assert.deepEqual(stripQuestionAssetDimensions({
    image_datas: ["asset:question-22.png?width=217&height=207"],
    code: "() => ({ image_datas: ['asset:question-22.png?width=217&height=207'] })",
  }), {
    image_datas: ["asset:question-22.png"],
    code: "() => ({ image_datas: ['asset:question-22.png'] })",
  })
})

test("image asset references preserve dimensions without changing the storage path", () => {
  const reference = imageAssetReference("question-2.png", 640, 480)
  assert.equal(reference, "asset:question-2.png?width=640&height=480")
  assert.deepEqual(parseImageAssetReference(reference), {
    path: "question-2.png",
    width: 640,
    height: 480,
  })
  assert.equal(imageAssetPath(reference), "question-2.png")
  assert.equal(imageAssetPath("asset:legacy.png"), "legacy.png")
})

test("fractional PDF display dimensions remain explicit instead of falling back to text-height inline images", () => {
  assert.deepEqual(parseImageAssetReference("asset:choice-a.png?width=106.669&height=116.025&size=custom"), {
    path: "choice-a.png", width: 106.669, height: 116.025, customSize: true,
  })
  assert.equal(parseImageAssetReference("asset:a.png?width=Infinity&height=-1")?.width, undefined)
  assert.equal(parseImageAssetReference("asset:a.png?width=Infinity&height=-1")?.height, undefined)
})

test("image labels remain metadata while path logic uses only the asset path", () => {
  const labelled = withImageAssetLabel("asset:question-2.png?width=640&height=480", "Figure 1")
  assert.equal(labelled, "asset:question-2.png?width=640&height=480&label=Figure+1")
  assert.equal(imageAssetLabel(labelled), "Figure 1")
  assert.equal(imageAssetPath(labelled), "question-2.png")
  assert.equal(stripQuestionAssetDimensions(labelled), "asset:question-2.png?label=Figure+1")
  assert.equal(withImageAssetLabel(labelled, ""), "asset:question-2.png?width=640&height=480")
})
