import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js"

/** Left, top, right, bottom in PDF points. */
export type Box = [number, number, number, number]
export interface SourceElement { id: string; type?: string; page?: number; bbox?: number[]; text?: string | null; asset?: string | null; role?: string }
export interface SourcePage { number: number; width?: number; height?: number; elements: SourceElement[] }
/** A region the AI located: page and bounds on a 0–1000 scale of that page. */
export interface LocatedRegion { page: number; bbox: number[] }
export interface CropRegion { page: number; box: Box }

const cropNamePattern = /(?:^|\/)page-\d+-context-[0-9a-f]+\.(?:png|jpg)$/
export const contextCropName = (page: number, signature: string, extension: "png" | "jpg") =>
  `page-${String(page).padStart(3, "0")}-context-${signature}.${extension}`
/** True for a picture that shows a context as printed (see context-source-crops.ts). */
export const isContextCrop = (reference: string) => cropNamePattern.test(imageAssetPath(reference) ?? "")

const area = (box: Box) => Math.max(0, box[2] - box[0]) * Math.max(0, box[3] - box[1])
/** How much of `inner` lies inside `outer`, 0 to 1. A line has no area, so every box is given a little. */
function share(inner: Box, outer: Box) {
  const [a, b] = [Math.max(inner[2] - inner[0], 0.1), Math.max(inner[3] - inner[1], 0.1)]
  const width = Math.min(inner[0] + a, outer[2]) - Math.max(inner[0], outer[0])
  const height = Math.min(inner[1] + b, outer[3]) - Math.max(inner[1], outer[1])
  return width <= 0 || height <= 0 ? 0 : (width * height) / (a * b)
}
const boxOf = (element: { bbox?: number[] }) => element.bbox?.length === 4 && element.bbox.every(Number.isFinite) ? element.bbox as Box : undefined

/**
 * Turns a located region into a crop that cuts nothing off: it grows to hold every source element that is mostly
 * inside, then gives up the edge where a question is printed. Undefined when the region is unusable or cannot be
 * separated from a question, so the context keeps its text.
 */
export function contextCropRegion(region: LocatedRegion, page: SourcePage | undefined, questionBoxes: readonly Box[]): CropRegion | undefined {
  if (!page?.width || !page.height || region.bbox.length !== 4 || !region.bbox.every(value => Number.isFinite(value) && value >= 0 && value <= 1000)) return undefined
  const [width, height] = [page.width, page.height]
  const located: Box = [region.bbox[0] * width / 1000, region.bbox[1] * height / 1000, region.bbox[2] * width / 1000, region.bbox[3] * height / 1000]
  if (located[2] - located[0] < 24 || located[3] - located[1] < 10) return undefined
  const box: Box = [...located]
  const reach = 0.03 * height
  for (const element of page.elements) {
    const bounds = boxOf(element)
    // A page scan or background covers everything and says nothing about this region.
    if (!bounds || element.role === "scanned-page" || area(bounds) > 0.9 * width * height) continue
    if (questionBoxes.some(question => share(bounds, question) > 0.5)) continue
    // One that reaches far outside is a background shared with the questions, not a letter or picture the edge cut.
    if (share(bounds, located) < 0.6 || bounds.some((edge, side) => (side < 2 ? located[side] - edge : edge - located[side]) > reach)) continue
    box[0] = Math.min(box[0], bounds[0]); box[1] = Math.min(box[1], bounds[1])
    box[2] = Math.max(box[2], bounds[2]); box[3] = Math.max(box[3], bounds[3])
  }
  const margin = 3
  const crop: Box = [Math.max(0, box[0] - margin), Math.max(0, box[1] - margin), Math.min(width, box[2] + margin), Math.min(height, box[3] + margin)]
  const full = crop[3] - crop[1]
  for (const question of questionBoxes) {
    if (share(question, crop) <= 0) continue
    if (question[1] - crop[1] >= crop[3] - question[3]) crop[3] = question[1] - 1
    else crop[1] = question[3] + 1
  }
  return crop[3] - crop[1] < 0.65 * full ? undefined : { page: region.page, box: crop }
}

const plainWords = (text: string) => text.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{N}]+/gu, " ").trim()

/**
 * Where a question is really printed, from the text mapped to it. An import can map a speech bubble of the shared
 * picture to the question that asks about it: text above the line that starts with the question's number, or whose
 * words belong to a context, is not the question's.
 */
export function printedQuestionBoxes(number: number, elements: ReadonlyArray<SourceElement & { page: number }>, contextWords: string): Array<{ page: number; box: Box }> {
  const texts = elements.flatMap(element => element.type === "text" && element.text?.trim() && boxOf(element) ? [{ ...element, box: boxOf(element)!, text: element.text }] : [])
  const start = texts.find(element => new RegExp(`^\\s*(?:q|question|câu|bài)?\\s*0*${number}\\s*[.):]`, "iu").test(element.text))
  const context = ` ${plainWords(contextWords)} `
  return texts.filter(element => {
    if (start && (element.page < start.page || (element.page === start.page && element.box[1] < start.box[1] - 3))) return false
    const words = plainWords(element.text)
    return element === start || words.split(" ").length < 3 || !context.includes(` ${words} `)
  }).map(({ page, box }) => ({ page, box }))
}

/** The picture's own place in the PDF, when the extraction knows it. */
function placeOf(reference: string, pages: readonly SourcePage[]) {
  const name = (imageAssetPath(reference) ?? "").split("/").at(-1)
  if (!name) return undefined
  for (const page of pages)
    for (const element of page.elements) {
      const bounds = boxOf(element)
      if (bounds && element.asset?.split("/").at(-1) === name) return { page: page.number, box: bounds }
    }
  return undefined
}

/** True when a crop already shows this picture. */
export function cropShowsPicture(reference: string, crops: readonly CropRegion[], pages: readonly SourcePage[]) {
  const place = placeOf(reference, pages)
  return Boolean(place && crops.some(crop => crop.page === place.page && share(place.box, crop.box) >= 0.8))
}
