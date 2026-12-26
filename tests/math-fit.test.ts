import assert from "node:assert/strict";
import test from "node:test";
import { normalizeInlineFractionStyle } from "../src/shared/ui/mathFit";

test("uses display-sized fractions in inline formulas", () => {
  assert.equal(
    normalizeInlineFractionStyle("AC = \\frac {1 + 57}{2} = 29", true),
    "AC = \\dfrac {1 + 57}{2} = 29",
  );
  assert.equal(normalizeInlineFractionStyle("\\frac{1}{2}", false), "\\frac{1}{2}");
  assert.equal(normalizeInlineFractionStyle("\\dfrac{1}{2} + \\tfrac{1}{3}", true), "\\dfrac{1}{2} + \\tfrac{1}{3}");
});
