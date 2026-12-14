const CSS_PIXELS_PER_PDF_POINT = 96 / 72;
const REFERENCE_SCAN_WIDTH = 594.75;

export interface PdfArtworkPage {
  number: number;
  width?: number;
  elements?: readonly { role?: unknown }[];
}

/** Page dimensions recorded by a scanner can be much smaller than a printed page. */
export function scannedPageWidths(pages: readonly PdfArtworkPage[]): Map<number, number> {
  return new Map(pages.flatMap(({ number, width, elements }) =>
    typeof width === "number" && Number.isFinite(width) && width > 0
      && elements?.some(element => element.role === "scanned-page") ? [[number, width]] : []));
}

/** Scale both axes by the same factor so figures keep their proportions on the page. */
export function pdfArtworkDisplaySize(bounds: unknown, scannedPageWidth?: number) {
  if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite)) return undefined;
  const [left, top, right, bottom] = bounds;
  if (right <= left || bottom <= top) return undefined;
  // Preserve ordinary paper sizes, including small rounding differences between A4 exports.
  const pageScale = scannedPageWidth && scannedPageWidth < REFERENCE_SCAN_WIDTH - 1
    ? REFERENCE_SCAN_WIDTH / scannedPageWidth : 1;
  const scale = CSS_PIXELS_PER_PDF_POINT * pageScale;
  return { width: (right - left) * scale, height: (bottom - top) * scale };
}
