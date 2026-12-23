import assert from "node:assert/strict";
import test from "node:test";
import { groupDataRows } from "../src/shared/ui/DataTableGroups.js";

test("a group's rows stay together, in their own order, where its first row sorts", () => {
  const rows = [{ id: "a" }, { id: "q1", pdf: "p" }, { id: "q2", pdf: "p" }, { id: "b" }, { id: "solo", pdf: "s" }];
  const sorted = [rows[3], rows[2], rows[0], rows[1], rows[4]];
  const grouped = groupDataRows(sorted, rows, row => row.pdf);
  assert.deepEqual(grouped.map(item => item.type === "header" ? `[${item.key}:${item.rows.length}]` : item.row.id), ["b", "[p:2]", "q1", "q2", "a", "solo"]);
});
