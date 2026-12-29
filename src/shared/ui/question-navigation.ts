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

/** Cmd+Left/Right on a Mac, Ctrl+Left/Right on Windows: one question back or forward. */
export function questionStepShortcut(
  event: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">,
): -1 | 1 | undefined {
  if (event.metaKey === event.ctrlKey || event.altKey || event.shiftKey) return undefined;
  return event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : undefined;
}

/** Adds the shortcut to the tooltip of the previous or next button. */
export function withQuestionStepShortcut(label: string, direction: -1 | 1, platform = navigator.platform): string {
  return `${label} (${platform.startsWith("Mac") ? "⌘" : "Ctrl+"}${direction < 0 ? "←" : "→"})`;
}
