import assert from "node:assert/strict";
import test from "node:test";
import { filterDataRows, filterOptions, type DataColumnFilter } from "../src/shared/ui/DataTableFilters.js";

type Row = { name: string; contest?: string; tags: string[] };
const rows: Row[] = [
  { name: "Đề thi ITMC 2019", contest: "ITMC", tags: ["quiz"] },
  { name: "IKMC Ecolier 2020", contest: "IKMC", tags: ["quiz", "euro"] },
  { name: "Handbook", tags: ["other"] },
];
const columns: Array<{ key: string; filter?: DataColumnFilter<Row> }> = [
  { key: "name", filter: { type: "text", value: row => row.name } },
  { key: "contest", filter: { type: "select", value: row => row.contest } },
  { key: "tags", filter: { type: "multi-select", value: row => row.tags } },
  { key: "plain" },
];
const names = (values: Record<string, string | string[]>) => filterDataRows(rows, columns, values).map(row => row.name);

test("filters rows by text (ignoring case and Vietnamese marks), one value, or any of several", () => {
  assert.equal(filterDataRows(rows, columns, {}), rows);
  assert.deepEqual(names({ name: "de thi" }), ["Đề thi ITMC 2019"]);
  assert.deepEqual(names({ contest: "IKMC" }), ["IKMC Ecolier 2020"]);
  assert.deepEqual(names({ tags: ["euro", "other"] }), ["IKMC Ecolier 2020", "Handbook"]);
  assert.deepEqual(names({ name: "20", tags: ["quiz"], contest: "" }), ["Đề thi ITMC 2019", "IKMC Ecolier 2020"]);
  assert.deepEqual(names({ name: "  ", tags: [] }), rows.map(row => row.name));
});

test("offers a list filter's own options, or the column's values in the rows", () => {
  assert.deepEqual(filterOptions(columns[1].filter!, rows).map(option => option.value), ["IKMC", "ITMC"]);
  assert.deepEqual(filterOptions(columns[2].filter!, rows).map(option => option.value), ["euro", "other", "quiz"]);
  assert.deepEqual(filterOptions({ type: "select", value: () => "", options: [{ value: "a", label: "A" }] }, rows), [{ value: "a", label: "A" }]);
});
