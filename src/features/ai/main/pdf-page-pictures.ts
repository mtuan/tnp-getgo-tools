import { pdfSourceReviewPrefix } from "./pdf-import-tolerance.js";

/** More pictures than this in one request would leave no room for the transcription itself. */
export const maxPagePictures = 60;

/**
 * The digital pages to show the AI as pictures. A PDF's stored text can differ from what it prints (italic math
 * letters saved as other characters, formulas not saved at all), so the text alone cannot be trusted. Scanned pages
 * are already attached as pictures.
 */
export function pagesToPicture(pages: Array<{ number: number; elements: Array<{ role?: string }> }>, only?: readonly number[]) {
  const digital = pages.filter(page => (!only || only.includes(page.number)) && !page.elements.some(element => element.role === "scanned-page"))
    .map(page => page.number);
  return { shown: digital.slice(0, maxPagePictures), left: digital.slice(maxPagePictures) };
}

/** The request's own contract; the transcription rule itself is in the getgo-ai import module. */
export const pagePicturesInstruction = " Pictures of the digital pages are attached after any scans, in context.pagePictures order. Follow the rule “The page picture decides” for every question. In textMismatch, name each place where the extracted text differs from the printed page, for example “-./0 is printed as ABCD”, or return an empty string when they agree.";

/** The review note for a question whose stored PDF text is not what the page prints. */
export function textMismatchWarning(mismatch: string | undefined) {
  const detail = mismatch?.replace(/\s+/g, " ").trim().replace(/[.\s]+$/, "");
  return detail ? `${pdfSourceReviewPrefix} the text stored in the PDF differs from the printed page (${detail.slice(0, 300)}).` : undefined;
}
