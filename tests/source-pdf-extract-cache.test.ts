import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { copyVerifiedSourceExtraction } from "../src/features/ai/main/pdf-import-checkpoints.js";
import { cachedSourceExtraction, sourceExtractCacheFolder } from "../src/features/topics/main/source-pdf-extract-cache.js";

test("an import reuses the extraction the Read source PDFs job saved for the same PDF", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "extract-cache-"));
  try {
    const pdf = path.join(root, "staging", "source.pdf");
    await fs.mkdir(path.dirname(pdf), { recursive: true });
    await fs.writeFile(pdf, "%PDF-1.4 test");
    const sha = createHash("sha256").update("%PDF-1.4 test").digest("hex");
    assert.equal(await cachedSourceExtraction(root, pdf), null);
    assert.equal(await copyVerifiedSourceExtraction(pdf, path.join(root, "out-1"), root), false);
    const cached = path.join(sourceExtractCacheFolder(root), sha);
    await fs.mkdir(cached, { recursive: true });
    await fs.writeFile(path.join(cached, "document.json"), JSON.stringify({ schemaVersion: 1, source: { sha256: sha }, pages: [] }));
    assert.equal(await cachedSourceExtraction(root, pdf), cached);
    assert.equal(await copyVerifiedSourceExtraction(pdf, path.join(root, "out-2"), root), true);
    assert.ok(await fs.stat(path.join(root, "out-2", "document.json")));
    // Without the repository root only the extraction beside the PDF counts.
    assert.equal(await copyVerifiedSourceExtraction(pdf, path.join(root, "out-3")), false);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
