const CSS_PIXELS_PER_PDF_POINT = 96 / 72;
const REFERENCE_SCAN_WIDTH = 594.75;
// Wider than the short side of A3 (842 pt) is not paper: the scanner recorded each pixel as one point.
const LARGEST_PAPER_WIDTH = 850;

export interface PdfArtworkPage {
  number: number;
  width?: number;
  height?: number;
  elements?: readonly { role?: unknown }[];
}

/**
 * Page dimensions recorded by a scanner can be much smaller or larger than a printed page. The width returned for
 * a page is the one to compare with A4; a landscape page of ordinary paper keeps its real size.
 */
export function scannedPageWidths(pages: readonly PdfArtworkPage[]): Map<number, number> {
  return new Map(pages.flatMap(({ number, width, height, elements }) => {
    if (typeof width !== "number" || !Number.isFinite(width) || width <= 0
      || !elements?.some(element => element.role === "scanned-page")) return [];
    if (width <= LARGEST_PAPER_WIDTH) return [[number, width]];
    const shortSide = typeof height === "number" && Number.isFinite(height) && height > 0 ? Math.min(width, height) : width;
    return [[number, shortSide > LARGEST_PAPER_WIDTH ? shortSide : REFERENCE_SCAN_WIDTH]];
  }));
}

/** Scale both axes by the same factor so figures keep their proportions on the page. */
export function pdfArtworkDisplaySize(bounds: unknown, scannedPageWidth?: number) {
  if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite)) return undefined;
  const [left, top, right, bottom] = bounds;
  if (right <= left || bottom <= top) return undefined;
  // Preserve ordinary paper sizes, including small rounding differences between A4 exports.
  const pageScale = scannedPageWidth && (scannedPageWidth < REFERENCE_SCAN_WIDTH - 1 || scannedPageWidth > LARGEST_PAPER_WIDTH)
    ? REFERENCE_SCAN_WIDTH / scannedPageWidth : 1;
  const scale = CSS_PIXELS_PER_PDF_POINT * pageScale;
  return { width: (right - left) * scale, height: (bottom - top) * scale };
}
