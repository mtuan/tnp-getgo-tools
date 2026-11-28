/** Converts supported image-answer storage formats into a renderable reference. */
export function imageAnswerPreviewValue(answerType: unknown, value: unknown): string | null {
  if (typeof value !== "string") return null;
  const imageType = String(answerType).toLowerCase() === "image";
  if (value.startsWith("asset:") || value.startsWith("data:image/"))
    return imageType ? value : null;
  const compact = value.replace(/\s/g, "");
  // Legacy static loading normalizes the unsupported `image` answer type to
  // `input`, so recognize unambiguous encoded image signatures independently.
  if (/^iVBORw0KGgo/.test(compact)) return `data:image/png;base64,${compact}`;
  if (/^\/9j\//.test(compact)) return `data:image/jpeg;base64,${compact}`;
  if (/^R0lGOD/.test(compact)) return `data:image/gif;base64,${compact}`;
  if (/^UklGR/.test(compact)) return `data:image/webp;base64,${compact}`;
  return null;
}
