const pdfReimportIdSuffix = /-pdf-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function v3QuizTitle(id: string, title: string): string {
  if (!pdfReimportIdSuffix.test(id)) return title;
  return title.replace(/(?: \(PDF import\))+$/, "") || title;
}

export function v3QuizBaseId(sourceId: string): string {
  let id = sourceId;
  while (pdfReimportIdSuffix.test(id)) id = id.replace(pdfReimportIdSuffix, "");
  return id;
}

export function planV3QuizIds(sourceIds: readonly string[], existing: ReadonlyMap<string, string>): Map<string, string> {
  const assigned = new Map(existing);
  const occupied = new Set(existing.values());
  const sorted = [...new Set(sourceIds)].sort((left, right) =>
    Number(left !== v3QuizBaseId(left)) - Number(right !== v3QuizBaseId(right)) || left.localeCompare(right));
  for (const sourceId of sorted) {
    if (assigned.has(sourceId)) continue;
    const base = v3QuizBaseId(sourceId);
    let id = base;
    for (let version = 2; occupied.has(id); version++) id = `${base}-${version}`;
    assigned.set(sourceId, id);
    occupied.add(id);
  }
  return assigned;
}
