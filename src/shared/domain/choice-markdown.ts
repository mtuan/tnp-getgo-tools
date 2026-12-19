// A choice is one line of text, never a list. Choices are rendered as Markdown,
// so a choice that starts with "+ ", "- ", "* " or "1. " (for example
// "+ for ![Figure](...)") would show as a bullet or a numbered item. The
// Markdown escape ("\+") shows the plain character in every renderer.
export function escapeChoiceListMarker(value: string): string {
  return value.replace(/^([ \t]*)([+*-])(?=[ \t])/u, "$1\\$2").replace(/^([ \t]*\d{1,9})([.)])(?=[ \t])/u, "$1\\$2");
}

// A picture inside a choice ("+ for ![Figure](...)") stays on the line of the
// word before it: the space before the picture becomes a no-break space.
export function keepChoiceImagesWithText(value: string): string {
  return value.replace(/(\S) (?=!\[[^\]\r\n]*\]\()/gu, "$1 ");
}

export function normalizeChoiceMarkdown(value: string): string {
  return keepChoiceImagesWithText(escapeChoiceListMarker(value));
}
