import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { sourceImageDisplaySize } from "../src/features/topics/main/source-image-size.js";
import { withImageReferenceChanged } from "../src/features/topics/domain/question-image-edit.js";
import { pdfArtworkDisplaySize, scannedPageWidths } from "../src/features/topics/domain/pdf-display-geometry.js";
import type { ContestQuizQuestionRecord } from "../src/shared/domain/models.js";

test("image size reset reads the import size from the PDF extraction", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "image-size-"));
  try {
    const quiz = path.join(root, "content-v3", "quiz");
    const manifest = path.join(quiz, "manifest.json");
    await fs.mkdir(path.join(quiz, "assets"), { recursive: true });
    await fs.mkdir(path.join(quiz, "source-extract"));
    for (const name of ["registered.png", "page-001-image-001.png", "page-001-image-002.png", "page-001-q1.png", "manual.png"])
      await fs.writeFile(path.join(quiz, "assets", name), name);
    await fs.writeFile(path.join(quiz, "source-extract", "derived-assets.json"),
      JSON.stringify([{ id: "a", asset: "assets/registered.png", displayWidth: 200, displayHeight: 100 }]));
    await fs.writeFile(path.join(quiz, "source-extract", "document.json"), JSON.stringify({
      extractor: { renderDpi: 600, displayDpi: 96 },
      pages: [
        { number: 1, elements: [{ asset: "assets/page-001-image-001.png", bbox: [0, 0, 72, 36] }] },
        { number: 2, width: 297.375, elements: [{ role: "scanned-page" },
          { asset: "assets/page-001-image-002.png", bbox: [0, 0, 72, 36], displayWidth: 96, displayHeight: 48 }] },
      ],
    }));
    const size = (name: string) => sourceImageDisplaySize(root, manifest, `asset:${name}?size=custom&width=999`, () => ({ width: 1250, height: 625 }));
    assert.deepEqual(await size("registered.png"), { width: 200, height: 100 });
    assert.deepEqual(await size("page-001-image-001.png"), { width: 96, height: 48 });
    assert.deepEqual(await size("page-001-image-002.png"), { width: 192, height: 96 });
    assert.deepEqual(await size("page-001-q1.png"), { width: 200, height: 100 });
    assert.equal(await size("manual.png"), null);
    await assert.rejects(size("../manifest.json"));
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test("an image change reaches its inline copies and leaves other images alone", () => {
  const question = {
    question_no: 1, text_en: "See ![a](asset:a.png?width=9) ![b](asset:b.png)", text_vn: "",
    image_datas: ["asset:a.png?width=9", "asset:b.png"],
    answer: { type: "text_choice", choices: { A: "![a](asset:a.png?width=9)", B: "2" } },
    explanation: { en: "![a](asset:a.png?width=9)", vi: "" },
  } as unknown as ContestQuizQuestionRecord;
  const reset = () => "asset:a.png?size=original";
  const body = withImageReferenceChanged(question, { kind: "question", index: 0 }, reset);
  assert.equal(body.text_en, "See ![a](asset:a.png?size=original) ![b](asset:b.png)");
  assert.deepEqual(body.image_datas, ["asset:a.png?size=original", "asset:b.png"]);
  assert.equal(body.explanation, question.explanation);
  const inline = withImageReferenceChanged(question, { kind: "inline", reference: "asset:a.png?width=9" }, reset);
  assert.equal((inline.answer as { choices: Record<string, string> }).choices.A, "![a](asset:a.png?size=original)");
  assert.equal((inline.explanation as { en: string }).en, "![a](asset:a.png?size=original)");
});

test("a scan recorded at one point per pixel is sized as an A4 page", () => {
  const elements = [{ role: "scanned-page" }];
  const widths = scannedPageWidths([
    { number: 1, width: 2024, height: 2712, elements },
    { number: 2, width: 842, height: 595, elements },
    { number: 3, width: 1191, height: 842, elements },
    { number: 4, width: 2712, height: 2024, elements },
  ]);
  const size = pdfArtworkDisplaySize([742.808, 1844.16, 1333.816, 2166.888], widths.get(1));
  assert.deepEqual([Math.round(size!.width), Math.round(size!.height)], [232, 126]);
  for (const page of [2, 3]) assert.deepEqual(pdfArtworkDisplaySize([0, 0, 72, 36], widths.get(page)), { width: 96, height: 48 });
  assert.equal(widths.get(4), 2024);
});
