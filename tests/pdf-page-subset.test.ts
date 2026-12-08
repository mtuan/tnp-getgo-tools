import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { PDFDocument } from "pdf-lib";
import { createPdfPageSubset } from "../src/features/ai/main/pdf-page-subset";

test("creates a PDF containing only the selected pages in source order", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-pdf-subset-"));
  const source = path.join(directory, "bundle.pdf");
  const destination = path.join(directory, "section.pdf");
  const document = await PDFDocument.create();
  for (const width of [101, 202, 303, 404]) document.addPage([width, 500]);
  await fs.writeFile(source, await document.save());
  const result = await createPdfPageSubset(source, destination, [2, 3]);
  const subset = await PDFDocument.load(await fs.readFile(destination));
  assert.deepEqual(result.originalPages, [2, 3]);
  assert.equal(subset.getPageCount(), 2);
  assert.deepEqual(subset.getPages().map(page => page.getWidth()), [202, 303]);
});
