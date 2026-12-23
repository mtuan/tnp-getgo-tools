type SortValue = string | number | undefined;

/** Orders two rows by a column's sort values. `undefined` (nothing to sort by) comes last in both directions. */
export function compareSortValues(left: SortValue, right: SortValue, direction: "asc" | "desc", collator: Intl.Collator): number {
  if (left === undefined || right === undefined) return Number(left === undefined) - Number(right === undefined);
  const comparison = typeof left === "number" && typeof right === "number"
    ? left - right
    : collator.compare(String(left), String(right));
  return direction === "asc" ? comparison : -comparison;
}
