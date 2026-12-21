import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { readManualFileFacts, saveManualFileFacts } from "../src/features/source-sites/main/source-file-facts-repository.js";

test("facts set by hand are saved per file, cleared with null, and bad input is refused", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "file-facts-"));
  try {
    assert.deepEqual(await readManualFileFacts(root), {});
    await saveManualFileFacts(root, "site/b.pdf", { contest: "IKMC", year: 2020 });
    await saveManualFileFacts(root, "site/a.pdf#1-4", { round: "main", kind: "paper" });
    assert.deepEqual(await readManualFileFacts(root), { "site/a.pdf#1-4": { round: "main", kind: "paper" }, "site/b.pdf": { contest: "IKMC", year: 2020 } });
    assert.deepEqual(Object.keys(JSON.parse(await readFile(path.join(root, "sources", "source-file-facts.json"), "utf8"))), ["site/a.pdf#1-4", "site/b.pdf"]);
    assert.equal(await saveManualFileFacts(root, "site/b.pdf", null), null);
    assert.deepEqual(Object.keys(await readManualFileFacts(root)), ["site/a.pdf#1-4"]);
    await assert.rejects(saveManualFileFacts(root, "../x.pdf", { year: 2020 }));
    await assert.rejects(saveManualFileFacts(root, "site/c.pdf", { year: "2020" }));
    await assert.rejects(saveManualFileFacts(root, "site/c.pdf", { other: 1 }));
  } finally { await rm(root, { recursive: true, force: true }); }
});
