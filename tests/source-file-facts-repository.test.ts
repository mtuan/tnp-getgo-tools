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

test("one fact changed in the table: set, typed year, back to what is read", async () => {
  const { withManualFact } = await import("../src/features/topics/domain/contest-source-candidates.js");
  assert.deepEqual(withManualFact(undefined, "contest", "IKMC"), { contest: "IKMC" });
  assert.deepEqual(withManualFact({ contest: "IKMC" }, "year", "2021"), { contest: "IKMC", year: 2021 });
  assert.deepEqual(withManualFact({ contest: "IKMC", round: "main" }, "contest", null), { round: "main" });
  assert.equal(withManualFact({ kind: "paper" }, "kind", null), null);
  // "" clears a fact by hand: the file has none, whatever is read.
  assert.deepEqual(withManualFact({ kind: "paper" }, "round", ""), { kind: "paper", round: "" });
  assert.deepEqual(withManualFact(undefined, "year", ""), { year: 0 });
  assert.throws(() => withManualFact(undefined, "year", "21"));
});

test("a row's grade is picked among its contest's levels", async () => {
  const { contestLevels } = await import("../src/features/topics/domain/contest-source-candidates.js");
  assert.deepEqual(contestLevels("ikmc", ["grade-3"]), ["pre-ecolier", "ecolier", "benjamin", "cadet", "junior", "student"]);
  assert.deepEqual(contestLevels("ITMC", ["grade-10", "grade-2", "answers"]), ["kindergarten", "grade-2", "grade-10"]);
  assert.equal(contestLevels(undefined, []).length, 13);
});
