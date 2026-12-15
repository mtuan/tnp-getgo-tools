import assert from "node:assert/strict";
import test from "node:test";
import { createTextContentIcon, legacyContentIcon, parseTextContentIcon, textContentIconFlagEmoji } from "../src/shared/domain/content-icon";

test("text icons keep their old string form when they have no flag or region", () => {
  assert.equal(legacyContentIcon(createTextContentIcon("2016", "amber")), "text:amber:2016");
  assert.deepEqual(parseTextContentIcon("text:amber:2016"), { type: "text", text: "2016", theme: "amber" });
});

test("text icons carry a flag and region through the object and string forms", () => {
  const icon = createTextContentIcon("2016", "amber", { flag: "ca", region: "Inter" });
  assert.deepEqual(icon, { type: "text", text: "2016", theme: "amber", flag: "CA", region: "Inter" });
  assert.equal(legacyContentIcon(icon), "text:amber:2016", "the published string stays readable by older apps");
  assert.deepEqual(parseTextContentIcon("text:amber:2016?flag=CA&region=Inter"), icon);
  assert.deepEqual(parseTextContentIcon({ type: "text", text: "2005", theme: "amber", region: "Euro" }), { type: "text", text: "2005", theme: "amber", region: "Euro" });
});

test("invalid flags and regions are dropped", () => {
  assert.deepEqual(createTextContentIcon("2016", "amber", { flag: "CAN", region: "International" }), { type: "text", text: "2016", theme: "amber" });
  assert.equal(textContentIconFlagEmoji("CA"), "🇨🇦");
});

test("region labels allow emoji and count each emoji once", () => {
  assert.equal(createTextContentIcon("2016", "amber", { region: "🏆Open" }).region, "🏆Open");
  assert.equal(createTextContentIcon("2016", "amber", { region: "🇻🇳 VN" }).region, "🇻🇳 VN");
  assert.equal(createTextContentIcon("2016", "amber", { region: "Seven77" }).region, undefined);
});
