/** The route in text pasted into the address field: a plain route, a quoted one, or a getgo-tools:// link. */
export function routeFromAddress(text: string): string {
  const value = text.trim().replace(/^(["'`])(.*)\1$/, "$2").trim();
  return value.replace(/^getgo-tools:\/*/i, "/");
}
