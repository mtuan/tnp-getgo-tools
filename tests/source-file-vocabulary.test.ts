import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { addVocabulary, emptyVocabulary, factChoices } from "../src/features/source-sites/domain/source-file-vocabulary.js";
import { addSourceFileVocabulary, readSourceFileVocabulary } from "../src/features/source-sites/main/source-file-facts-repository.js";

test("values added by hand join the dropdowns; grades, rounds and regions only under their contest", () => {
  let vocabulary = addVocabulary(emptyVocabulary(), "contest", undefined, "hkimo");
  vocabulary = addVocabulary(vocabulary, "level", "timo", "kindergarten-2");
  vocabulary = addVocabulary(vocabulary, "round", "TIMO", "Heat");
  vocabulary = addVocabulary(vocabulary, "region", "IKMC", "Canada");
  const choices = factChoices([{ contest: "TIMO", level: "grade-3", year: 2020 }, { contest: "IKMC", round: "Final", year: 2021 }], vocabulary);
  assert.deepEqual(choices.contests, ["HKIMO", "IKMC", "TIMO"]);
  assert.deepEqual(choices.years, ["2021", "2020"]);
  assert.deepEqual(choices.levels("TIMO"), ["kindergarten", "grade-3", "kindergarten-2"]);
  assert.deepEqual(choices.rounds("TIMO"), ["Pre-NE", "Heat", "Final"]);
  assert.deepEqual(choices.rounds("IKMC"), ["Final"]);
  assert.deepEqual(choices.regions("IKMC"), ["Canada"]);
  assert.deepEqual(choices.regions("TIMO"), []);
});

test("the vocabulary is saved with the sources and bad input is refused", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "vocabulary-"));
  try {
    await addSourceFileVocabulary(root, "round", "TIMO", "Heat");
    await addSourceFileVocabulary(root, "round", "TIMO", "Heat");
    assert.deepEqual((await readSourceFileVocabulary(root)).rounds, { TIMO: ["Heat"] });
    await assert.rejects(addSourceFileVocabulary(root, "year", "TIMO", "x"));
    await assert.rejects(addSourceFileVocabulary(root, "round", "TIMO", ""));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("a type named by hand is catalogued as other and offered everywhere", async () => {
  const { withManualFact } = await import("../src/features/topics/domain/contest-source-candidates.js");
  assert.deepEqual(withManualFact({ year: 2020 }, "kind", "Đề minh họa"), { year: 2020, kind: "other", type: "Đề minh họa" });
  assert.deepEqual(withManualFact({ kind: "other", type: "Đề minh họa" }, "kind", "paper"), { kind: "paper" });
  assert.equal(withManualFact({ kind: "other", type: "Đề minh họa" }, "kind", null), null);
  const vocabulary = addVocabulary(emptyVocabulary(), "kind", undefined, "Đề minh họa");
  assert.deepEqual(factChoices([{ customType: "Sách" }], vocabulary).types, ["Đề minh họa", "Sách"]);
});
