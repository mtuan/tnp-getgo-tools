/** The route in text pasted into the address field: a plain route, a quoted one, a getgo-tools:// link, or one copied with "&amp;" for "&". */
export function routeFromAddress(text: string): string {
  const value = text.replace(/&(?:amp;)+/gi, "&").trim().replace(/^(["'`])(.*)\1$/, "$2").trim();
  return value.replace(/^getgo-tools:\/*/i, "/");
}
