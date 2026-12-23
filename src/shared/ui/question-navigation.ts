export function adjacentQuestionValue(
  items: readonly { value: string; reviewed?: boolean; ignoredLabel?: string }[],
  value: string,
  direction: -1 | 1,
  unreviewedOnly = false,
): string | undefined {
  const current = items.findIndex(item => item.value === value);
  if (current < 0) return undefined;
  for (let index = current + direction; index >= 0 && index < items.length; index += direction) {
    if (!unreviewedOnly || !(items[index].reviewed || items[index].ignoredLabel)) return items[index].value;
  }
  return undefined;
}

export function reviewAdvanceRequested(event: Pick<MouseEvent, "metaKey" | "ctrlKey">): boolean {
  return event.metaKey || event.ctrlKey;
}
