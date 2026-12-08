export type DiffChangeKind = "added" | "updated" | "deleted";
export type DiffPart = {
  kind: "equal" | "dynamic" | "static";
  value: string;
  change?: DiffChangeKind;
};

function tokenize(value: string): string[] {
  return value.match(/(\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_])/gu) ?? [];
}

export function questionTextDiff(
  dynamicValue: string,
  staticValue: string,
  newSide: "dynamic" | "static" = "dynamic",
): DiffPart[] {
  const left = tokenize(dynamicValue);
  const right = tokenize(staticValue);
  const lengths = Array.from({ length: left.length + 1 }, () =>
    new Uint32Array(right.length + 1));
  for (let leftIndex = left.length - 1; leftIndex >= 0; leftIndex -= 1)
    for (let rightIndex = right.length - 1; rightIndex >= 0; rightIndex -= 1)
      lengths[leftIndex][rightIndex] = left[leftIndex] === right[rightIndex]
        ? lengths[leftIndex + 1][rightIndex + 1] + 1
        : Math.max(lengths[leftIndex + 1][rightIndex], lengths[leftIndex][rightIndex + 1]);

  const parts: DiffPart[] = [];
  const append = (kind: DiffPart["kind"], value: string) => {
    const previous = parts.at(-1);
    if (previous?.kind === kind) previous.value += value;
    else parts.push({ kind, value });
  };
  let leftIndex = 0;
  let rightIndex = 0;
  while (leftIndex < left.length || rightIndex < right.length) {
    if (left[leftIndex] === right[rightIndex]) {
      append("equal", left[leftIndex++]);
      rightIndex += 1;
    } else if (rightIndex >= right.length || (leftIndex < left.length
      && lengths[leftIndex + 1][rightIndex] >= lengths[leftIndex][rightIndex + 1])) {
      append("dynamic", left[leftIndex++]);
    } else append("static", right[rightIndex++]);
  }

  for (let start = 0; start < parts.length;) {
    if (parts[start].kind === "equal") {
      start += 1;
      continue;
    }
    let end = start;
    const sides = new Set<DiffPart["kind"]>();
    while (end < parts.length && parts[end].kind !== "equal") sides.add(parts[end++].kind);
    const change: DiffChangeKind = sides.size > 1
      ? "updated"
      : sides.has(newSide) ? "added" : "deleted";
    for (let index = start; index < end; index += 1) parts[index].change = change;
    start = end;
  }
  return parts;
}
