import assert from "node:assert/strict";
import test from "node:test";
import { missingIndents, restoreTemplateIndents } from "../src/features/quiz-editor/domain/dynamic-indent-repair.js";

test("only missing leading spaces count as a repairable difference", () => {
  assert.deepEqual([...missingIndents("- a\n  b\n- c", "- a\nb\n- c")!], [[1, "  "]]);
  assert.equal(missingIndents("- a\n  b", "- a\nB"), undefined);
  assert.equal(missingIndents("- a\nb", "- a\n  b"), undefined);
  assert.equal(missingIndents("- a\n  b", "- a"), undefined);
});

test("indents go back into the template, not into its expressions or the other language", () => {
  const source = "({ n }) => ({ en: QB.fmt`- a ${[n,\n1].length}\nb ${n}\n- c`, vi: QB.fmt`- a\nb\n- c` })";
  const missing = new Map([[1, "  "]]);
  assert.equal(restoreTemplateIndents(source, "en", missing, 3), source.replace("\nb ${n}", "\n  b ${n}"));
  assert.equal(restoreTemplateIndents(source, "en", missing, 4), undefined);
  assert.equal(restoreTemplateIndents("() => ({ en: n ? QB.fmt`a` : QB.fmt`b` })", "en", missing, 1), undefined);
});
