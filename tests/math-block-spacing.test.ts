import assert from "node:assert/strict";
import test from "node:test";
import { trimBesideMathBlock } from "../src/shared/ui/markdownMath";

test("the line break next to a formula on its own line adds no empty line", () => {
  assert.equal(trimBesideMathBlock("Known that\n", false, true), "Known that");
  assert.equal(trimBesideMathBlock("\n", true, true), "");
  assert.equal(trimBesideMathBlock("\nFind it.\nNow.", true, false), "Find it.\nNow.");
});

test("line breaks elsewhere stay", () => {
  assert.equal(trimBesideMathBlock("\nOne\nTwo\n", false, false), "\nOne\nTwo\n");
});
