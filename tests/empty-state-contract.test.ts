import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("the shared empty state fills the route view by default and supports bounded sections", () => {
  const component = readFileSync(new URL("../src/shared/ui/EmptyState.tsx", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../src/renderer/styles.css", import.meta.url), "utf8");
  assert.match(component, /scope = "page"/);
  assert.match(component, /scope\?: "page" \| "section"/);
  assert.match(styles, /\.ui-empty-state-page \{ width: 100%; min-height: 100%; \}/);
  assert.match(styles, /\.content:has\(\.ui-empty-state-page\)[\s\S]*\.manager \{[\s\S]*height: 100%;[\s\S]*min-height: 100%/);
});

test("shared table primitives use the canonical empty state instead of rendering empty rows", () => {
  for (const file of ["DataTable.tsx", "TreeDataTable.tsx", "EditTable.tsx"]) {
    const source = readFileSync(new URL(`../src/shared/ui/${file}`, import.meta.url), "utf8");
    assert.match(source, /EmptyState/);
  }
  const dataTable = readFileSync(new URL("../src/shared/ui/DataTable.tsx", import.meta.url), "utf8");
  assert.match(dataTable, /emptyScope = "section"/);
  assert.doesNotMatch(dataTable, /!rows\.length && \(\s*<tr>/);
});
