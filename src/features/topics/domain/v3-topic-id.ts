export function topicSlug(name: string) {
  const slug = name.replace(/[Đđ]/g, letter => letter === "Đ" ? "D" : "d")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return /^[a-z]/.test(slug) ? slug : `topic-${slug || "new"}`;
}

export function uniqueTopicId(name: string, existing: Set<string>) {
  const base = topicSlug(name);
  if (!existing.has(base)) return base;
  let suffix = 2;
  while (existing.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}
