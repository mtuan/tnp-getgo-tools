import assert from "node:assert/strict";
import test from "node:test";
import { dataTableHeaderRows, type DataColumn } from "../src/shared/ui/DataTable.js";

const column = (key: string, groups: string[] = []): DataColumn<number> =>
  ({ key, title: key, render: () => null, groups: groups.map(group => ({ key: group, title: group })) });

test("builds a grouped header: groups span their columns, leaves span the rows below", () => {
  const rows = dataTableHeaderRows([
    column("year"),
    column("a-inter", ["main", "a"]), column("a-euro", ["main", "a"]),
    column("b-inter", ["main", "b"]),
    column("xb-inter", ["x", "b"]),
    column("source", ["none"]),
  ]);
  const shape = rows.map(row => row.map(cell => [String(cell.title), cell.colSpan, cell.rowSpan]));
  assert.deepEqual(shape, [
    [["year", 1, 3], ["main", 3, 1], ["x", 1, 1], ["none", 1, 1]],
    [["a", 2, 1], ["b", 1, 1], ["b", 1, 1], ["source", 1, 2]],
    [["a-inter", 1, 1], ["a-euro", 1, 1], ["b-inter", 1, 1], ["xb-inter", 1, 1]],
  ]);
});

test("a table without groups keeps one header row", () => {
  assert.deepEqual(dataTableHeaderRows([column("a"), column("b")]).map(row => row.map(cell => cell.rowSpan)), [[1, 1]]);
});
