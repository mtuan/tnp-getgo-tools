import assert from "node:assert/strict";
import test from "node:test";
import { validateAiAssetFormat } from "../src/features/ai/domain/validate-ai-assets.js";

test("rejects unresolved inline placeholders in static choices and generated code", () => {
  assert.throws(() => validateAiAssetFormat({ revision: { choices: [{ value: "[inline asset: p3-drawing-10]" }] } }), /placeholder/);
  assert.throws(() => validateAiAssetFormat({ proposal: { questionGeneratorTs: "QB.fmt`[inline asset: plus]`" } }), /placeholder/);
  assert.throws(() => validateAiAssetFormat({ choices: { A: "![plus](p3-drawing-10)" } }), /element ID/);
});

test("accepts actual Markdown inline asset references mixed with choice text", () => {
  assert.doesNotThrow(() => validateAiAssetFormat({ choices: { A: "![plus](asset:plus.png) and ![triangle](asset:triangle.png)" } }));
});
