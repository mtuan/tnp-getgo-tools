type ShortcutKey = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">

/** Cmd+G on a Mac, Ctrl+G on Windows: another version of the dynamic question on screen. */
export function isGenerateShortcut(event: ShortcutKey): boolean {
  return (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "g"
}

/** Adds the shortcut to a button's tooltip. */
export function withGenerateShortcut(label: string, platform = navigator.platform): string {
  return `${label} (${platform.startsWith("Mac") ? "⌘G" : "Ctrl+G"})`
}
