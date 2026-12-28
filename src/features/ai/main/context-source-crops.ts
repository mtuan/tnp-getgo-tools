import { createHash } from "node:crypto"
import { execFile } from "node:child_process"
import { promises as fs } from "node:fs"
import path from "node:path"
import { promisify } from "node:util"
import { findPython } from "../../topics/main/pdf-source-extraction.js"
import { scannedPageWidths } from "../../topics/domain/pdf-display-geometry.js"
import type { CliAiProvider } from "./cli-ai-provider.js"
import {
  contextCropName, contextCropRegion, cropShowsPicture,
  type Box, type CropRegion, type LocatedRegion, type SourcePage,
} from "./context-crop-regions.js"
import { sourceDisplayReference } from "./pdf-import-tolerance.js"

/** A context to show as printed. `pages` are where its questions are; the context may start on the page before. */
export interface ContextToCrop { id: string; text: string; images: string[]; questions: number[]; pages: number[] }
export interface ContextCrop {
  /** The context's new pictures: the crops in reading order, then any picture the crops do not show. */
  images: string[]
  regions: CropRegion[]
}

const exec = promisify(execFile)
/** Papers without known question pages are searched whole, up to this many pages. */
const maximumPages = 30

const outputSchema = {
  type: "object", additionalProperties: false, required: ["contexts"], properties: { contexts: { type: "array", items: {
    type: "object", additionalProperties: false, required: ["contextId", "regions"], properties: {
      contextId: { type: "string" },
      regions: { type: "array", items: { type: "object", additionalProperties: false, required: ["page", "bbox"], properties: {
        page: { type: "integer" }, bbox: { type: "array", items: { type: "number" }, minItems: 4, maxItems: 4 },
      } } },
    },
  } } },
}

// The rules live in the getgo-ai skill (references/import.md, "Showing a context as printed"); this is the task's contract.
const systemPrompt = "Locate each shared context on the rendered PDF pages, following the getgo-ai skill's “Showing a context"
  + " as printed” rules. Each attached image is one page, listed in context.pages. context.contexts gives each context's ID,"
  + " its transcribed text and the numbers of the questions that use it. For every context return its regions in reading"
  + " order: page, and bbox as [left, top, right, bottom] on a 0–1000 scale of that page's width and height, measured from"
  + " the top-left. The blue grid lines carry that scale: they stand every 50 units, with their values along the top and"
  + " left margins. The grid is not part of the page. Return an empty regions array for a context that should stay text or cannot be cropped cleanly."

// Pages as the AI sees them, under a thin 0–1000 grid labelled in the margin, so it reads coordinates instead of guessing.
const gridScript = `
import json, sys, fitz
pdf, folder = fitz.open(sys.argv[1]), sys.argv[2]
for number in json.loads(sys.argv[3]):
    source = pdf[number - 1]
    width, height, margin = source.rect.width, source.rect.height, 24
    page = fitz.open().new_page(width=width + margin, height=height + margin)
    page.insert_image(fitz.Rect(margin, margin, margin + width, margin + height), pixmap=source.get_pixmap(dpi=130, alpha=False))
    for mark in range(0, 1001, 50):
        x, y, line = margin + mark * width / 1000, margin + mark * height / 1000, 0.6 if mark % 100 == 0 else 0.25
        page.draw_line((x, margin), (x, margin + height), color=(0, 0.35, 1), width=line, stroke_opacity=0.5)
        page.draw_line((margin, y), (margin + width, y), color=(0, 0.35, 1), width=line, stroke_opacity=0.5)
        page.insert_text((x - 7, margin - 5), str(mark), fontsize=8)
        page.insert_text((1, y + 3), str(mark), fontsize=8)
    page.get_pixmap(dpi=130, alpha=False).save(f"{folder}/page-{number:03d}.png")
`

/** Renders the pages with their coordinate grid; returns each page's file. */
export async function renderGridPages(pdf: string, pages: readonly number[], folder: string) {
  await exec(await findPython(), ["-I", "-W", "ignore", "-c", gridScript, pdf, folder, JSON.stringify(pages)], { timeout: 120_000 })
  return new Map(pages.map(page => [page, path.join(folder, `page-${String(page).padStart(3, "0")}.png`)]))
}

// Vectors stay sharp at 200 dpi; the cap keeps a full page at a size a phone can load.
const cropScript = `
import json, sys, fitz
sys.dont_write_bytecode = True
sys.path.insert(0, sys.argv[4])
from watermark import clean_page

def settle(page, box):
    # Moves each edge that cuts through ink to the nearest clear gap: outwards, unless the ink barely enters the crop.
    reach, zoom = 14, 2
    area = (fitz.Rect(box) + (-reach, -reach, reach, reach)) & page.rect
    ink = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), clip=area, colorspace=fitz.csGRAY, alpha=False, annots=False)
    data, stride, left, top = ink.samples, ink.stride, ink.x, ink.y
    edge = [round(value * zoom) - (left if index % 2 == 0 else top) for index, value in enumerate(box)]
    def clear(index, at):
        line = data[at * stride + max(edge[0], 0):at * stride + edge[2]] if index % 2 else data[max(edge[1], 0) * stride + at:edge[3] * stride:stride]
        return not line or max(line) - min(line) < 24
    result = list(box)
    for index in (1, 3, 0, 2):
        size, outward = (ink.height if index % 2 else ink.width), (-1 if index < 2 else 1)
        start = min(max(edge[index] - (index > 1), 0), size - 1)
        def gap(step):
            return next((n for n in range(reach * zoom) if 0 <= start + step * n < size and clear(index, start + step * n)), None)
        out, back = gap(outward), gap(-outward)
        if out == 0 or (out is None and back is None):
            continue
        move = -back if out is None or (back is not None and back * 3 < out) else out
        result[index] = box[index] + outward * move / zoom
        edge[index] += outward * move
    return list(fitz.Rect(result) & page.rect)

pdf, folder = fitz.open(sys.argv[1]), sys.argv[2]
for item in json.loads(sys.argv[3]):
    page = clean_page(pdf[item["page"] - 1])
    item["box"] = settle(page, item["box"])
    clip = fitz.Rect(item["box"])
    scale = min(200 / 72, 2200 / max(clip.width, clip.height))
    pixmap = page.get_pixmap(matrix=fitz.Matrix(scale, scale), clip=clip, alpha=False, annots=False)
    data, kind = pixmap.tobytes("png"), "png"
    if len(data) > 1000000:
        data, kind = pixmap.tobytes("jpg", jpg_quality=90), "jpg"
    with open(f"{folder}/{item['key']}.{kind}", "wb") as output:
        output.write(data)
    print(json.dumps(item["box"]))
`

/** Cuts the regions out of the PDF, without its page watermark, into `assets`; returns each region's picture reference, in order. */
export async function renderContextCrops(root: string, pdf: string, regions: readonly CropRegion[], assets: string, scanWidths: ReadonlyMap<number, number>) {
  if (!regions.length) return []
  const folder = await fs.mkdtemp(path.join(path.dirname(assets), ".context-crops-"))
  try {
    const { stdout } = await exec(await findPython(), ["-I", "-W", "ignore", "-c", cropScript, pdf, folder,
      JSON.stringify(regions.map(({ page, box }, index) => ({ key: `crop-${index}`, page, box }))), path.join(root, "tools", "pdf-source-extractor")], { timeout: 60_000 })
    const boxes = stdout.trim().split("\n").map(line => JSON.parse(line) as Box)
    const files = await fs.readdir(folder)
    await fs.mkdir(assets, { recursive: true })
    return await Promise.all(regions.map(async ({ page }, index) => {
      const file = files.find(name => name.startsWith(`crop-${index}.`))
      if (!file) throw new Error(`Page ${page} could not be cropped.`)
      const bytes = await fs.readFile(path.join(folder, file))
      const name = contextCropName(page, createHash("sha256").update(bytes).digest("hex").slice(0, 16), file.endsWith("jpg") ? "jpg" : "png")
      await fs.writeFile(path.join(assets, name), bytes)
      return sourceDisplayReference(name, { bbox: boxes[index] }, scanWidths.get(page))
    }))
  } finally {
    await fs.rm(folder, { recursive: true, force: true })
  }
}

/**
 * Finds each context on its PDF pages and cuts it out as printed, one picture per page region. A context the AI cannot
 * locate cleanly is left out of the result and keeps its text.
 */
export async function cropContextsFromSource({ root, pdf, pages, assets, contexts, questionBoxes, generate }: {
  /** The quiz repository, which holds the PDF tools. */
  root: string
  pdf: string
  pages: readonly SourcePage[]
  assets: string
  contexts: readonly ContextToCrop[]
  /** Where the questions' own text is printed, so a crop never includes a question. */
  questionBoxes: ReadonlyArray<{ page: number; box: Box }>
  generate: CliAiProvider["generate"]
}): Promise<Map<string, ContextCrop>> {
  const result = new Map<string, ContextCrop>()
  const known = new Set(pages.map(page => page.number))
  const wanted = contexts.some(context => !context.pages.length) ? [...known].slice(0, maximumPages)
    : [...new Set(contexts.flatMap(context => [Math.min(...context.pages) - 1, ...context.pages]))].filter(page => known.has(page)).sort((left, right) => left - right)
  if (!contexts.length || !wanted.length) return result
  const folder = await fs.mkdtemp(path.join(path.dirname(assets), ".context-pages-"))
  try {
    const rendered = await renderGridPages(pdf, wanted, folder)
    const response = await generate({
      promptCacheKey: "getgo-pdf-scan-context-regions",
      systemPrompt,
      payload: {
        task: "locate-shared-contexts", currentDate: new Date().toISOString().slice(0, 10),
        administratorInstructions: "Locate the shared contexts on the pages.",
        context: { sourceOnly: true, pages: [...rendered].map(([page, file]) => ({ page, file: path.basename(file) })),
          contexts: contexts.map(({ id, text, questions, pages: near }) => ({ contextId: id, text, questions, ...(near.length ? { questionPages: near } : {}) })),
          imagePaths: [...rendered.values()] },
      },
      outputSchema,
    })
    const located = (response.output as { contexts?: Array<{ contextId: string; regions: LocatedRegion[] }> }).contexts ?? []
    const scanWidths = scannedPageWidths(pages as Parameters<typeof scannedPageWidths>[0])
    for (const context of contexts) {
      const found = located.find(item => item.contextId === context.id)?.regions ?? []
      const regions = found.map(region => rendered.has(region.page)
        ? contextCropRegion(region, pages.find(page => page.number === region.page), questionBoxes.filter(item => item.page === region.page).map(item => item.box))
        : undefined)
      // Half a passage is worse than its text: every region must be usable.
      if (!regions.length || regions.some(region => !region)) continue
      const crops = regions as CropRegion[]
      // Always cut out, even when a picture already covers the area: a PDF's own picture is often only the background,
      // with the words and bubbles printed over it.
      const references = await renderContextCrops(root, pdf, crops, assets, scanWidths)
      result.set(context.id, { regions: crops,
        images: [...new Set([...references, ...context.images.filter(reference => !cropShowsPicture(reference, crops, pages))])] })
    }
    return result
  } finally {
    await fs.rm(folder, { recursive: true, force: true })
  }
}
