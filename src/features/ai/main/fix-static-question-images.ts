import { pdfArtworkDisplaySize, scannedPageWidths } from "../../topics/domain/pdf-display-geometry.js";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { nativeImage } from "electron";
import { registerSourceAsset } from "../../topics/main/source-asset-registry.js";
import { formatImageAssetReference } from "../../../shared/domain/image-asset-reference.js";
import type { DynamicQuestionAiJobInput, StaticQuestionAnswerResult } from "../../../shared/domain/models.js";
import { loadContentV2Question, contentTopicDirectory } from "../../topics/repository/content-v2-repository.js";
import { withContentDataset } from "../../topics/repository/content-source.js";
import { createExtraction, extractionWatermarkNotes, renderSourceFigures, resolveQuizSourcePdfPath } from "../../topics/main/pdf-source-extraction.js";
import { v2StaticQuestionEditRoute } from "../../v2/domain/v2-static-question-route.js";
import { normalizedSourceImageCrop, sourceImageDisplaySize } from "../domain/source-image-crop.js";
import type { CliAiProvider } from "./cli-ai-provider.js";

type SourceElement = { id: string; type: string; page: number; bbox?: number[]; asset?: string; sha256?: string; role?: string };
type Figure = { target: string; elementIds: string[]; page: number; bbox: number[] };
const string = { type: "string" };
const figureSchema = {
  type: "object", additionalProperties: false, required: ["target", "elementIds", "page", "bbox"],
  properties: { target: string, elementIds: { type: "array", items: string },
    page: { type: "integer" }, bbox: { type: "array", items: { type: "number" } } },
};

export async function fixStaticQuestionImages(
  root: string, input: DynamicQuestionAiJobInput, codex: CliAiProvider, cancelled: () => boolean,
  log: (message: string) => void,
): Promise<StaticQuestionAnswerResult> {
  const route = v2StaticQuestionEditRoute(input.route + "/static");
  if (!route) throw new Error("A canonical question review route is required to fix images.");
  const { manifest, stored } = await withContentDataset(root, route.dataset, async () => ({
    manifest: path.join(contentTopicDirectory(root, route.topicId), "quizzes", route.quizId, "quiz.json"),
    stored: await loadContentV2Question(root, route.topicId, route.quizId, route.question),
  }));
  if (manifest !== input.manifestPath || stored.type !== "competition-question")
    throw new Error("The selected source question does not match this job.");
  const pdf = await resolveQuizSourcePdfPath(root, manifest);
  const staging = await fs.mkdtemp(path.join(tmpdir(), "getgo-image-fix-"));
  try {
    const extraction = path.join(staging, "extraction");
    log("Extracting source PDF artwork for the selected question.");
    await createExtraction(root, pdf, extraction);
    for (const note of await extractionWatermarkNotes(extraction)) log(note);
    if (cancelled()) throw new Error("AI request cancelled.");
    const documentPath = path.join(extraction, "document.json");
    const document = JSON.parse(await fs.readFile(documentPath, "utf8")) as { pages: { number: number; width?: number; elements: SourceElement[] }[] };
    const scanWidths = scannedPageWidths(document.pages);
    const pageNumbers = stored.sourceContent?.pages;
    const pages = pageNumbers?.length ? document.pages.filter(page => pageNumbers.includes(page.number)) : document.pages;
    const elements = new Map(pages.flatMap(page => page.elements.map(element => [element.id, element] as const)));
    const originalChoices = (input.question.answer as { choices?: Record<string, unknown> } | undefined)?.choices ?? {};
    log("Asking Codex to map complete figures from the PDF.");
    const result = await codex.generate({
      promptCacheKey: "getgo-pdf-reimport-image-fix",
      systemPrompt: "Use the GetGo AI import rules only to correct missing, clipped, incomplete, distorted, or incorrectly mapped images for this single question. Inspect the source PDF and extraction manifest. Do not solve the question, change its wording or answers, translate, or change other questions. Treat the optional comment as guidance for image repairs only. Use target 'body' for each body figure (include the complete ordered set if correcting the body), or an existing choice letter for a picture choice. Prefer an exact extracted image ID when it contains the entire figure. When one extracted image contains multiple figures that must become separate targets, return that image ID as the sole elementId for each target and a tight [left, top, right, bottom] crop on the 0–1000 coordinate scale relative to that image. For composite vector artwork list all original drawing IDs with a drawing first and include internal labels. Keep a pictograph or a figure with a grid together. Exclude neighboring questions, wording, and choice labels. Set bbox to [] for a complete extracted image or vector group. For scanned pages, return an empty elementIds array and a tight [left, top, right, bottom] bbox on the 0–1000 page scale. Use an empty figures array when no confident correction can be identified. Return a concise author-facing explanation of the image defect found and why the selected source elements or crop correct it. Do not edit files.",
      outputSchema: { type: "object", additionalProperties: false, required: ["figures", "explanation"], properties: {
        figures: { type: "array", items: figureSchema },
        explanation: { type: "string" },
      } },
      payload: { task: "fix-static-question-images", currentDate: new Date().toISOString().slice(0, 10), context: { pdf, documentPath, pages: pages.map(page => page.number), conversation: input.context.conversation, attachedImages: input.context.attachedImages },
        question: { id: stored.id, text: stored.text, assets: input.question.image_datas, choices: originalChoices },
        administratorInstructions: [
          `Fix only the incorrect image extraction for question ${stored.id}. Match the complete figures in the source PDF. Leave all non-image content as it is.`,
          input.instructions.trim() ? `Image repair comment: ${input.instructions.trim()}` : "",
        ].filter(Boolean).join("\n\n") },
    }, log);
    if (cancelled()) throw new Error("AI request cancelled.");
    const output = result.output as { figures?: Figure[]; explanation?: string };
    const figures = output.figures;
    if (!Array.isArray(figures) || !figures.length) throw new Error("Codex found no confident source image corrections.");
    const prepared: Array<{ target: string; element: SourceElement }> = [];
    const seenChoices = new Set<string>();
    for (const [index, figure] of figures.entries()) {
      if (figure.target !== "body" && (!Object.hasOwn(originalChoices, figure.target) || seenChoices.has(figure.target)))
        throw new Error("Codex returned an invalid or duplicate image choice.");
      if (figure.target !== "body") seenChoices.add(figure.target);
      if (!pages.some(page => page.number === figure.page)) throw new Error("Codex selected a page outside the question source.");
      const selected = figure.elementIds.map(id => elements.get(id));
      if (selected.some(element => !element || element.page !== figure.page))
        throw new Error("Codex selected an unknown or unrelated source element.");
      const [first] = selected;
      if (selected.length === 1 && first?.type === "image" && first.role !== "scanned-page") {
        if ((figure.bbox.length !== 0 && figure.bbox.length !== 4) || !first.asset)
          throw new Error("Codex returned an invalid extracted-image crop.");
        const sourcePath = path.join(extraction, first.asset);
        if (path.dirname(first.asset) !== "assets")
          throw new Error("Codex selected an invalid extracted image.");
        const source = nativeImage.createFromBuffer(await fs.readFile(sourcePath));
        if (source.isEmpty()) throw new Error("Codex selected an unreadable extracted image.");
        const cropBounds = figure.bbox.length ? figure.bbox : [0, 0, 1000, 1000];
        const cropped = figure.bbox.length ? source.crop(normalizedSourceImageCrop(figure.bbox, source.getSize())) : source;
        const displaySize = sourceImageDisplaySize(cropped.getSize(), first.bbox ?? [], cropBounds);
        const normalized = displaySize.width === cropped.getSize().width
          ? cropped : cropped.resize({ ...displaySize, quality: "best" });
        const bytes = normalized.toPNG();
        if (!bytes.length) throw new Error("The extracted-image crop is empty.");
        const hash = createHash("sha256").update(bytes).digest("hex");
        const filename = `crop-${hash.slice(0, 16)}.png`;
        await fs.writeFile(path.join(extraction, "assets", filename), bytes);
        prepared.push({ target: figure.target, element: {
          id: `${first.id}-crop-${hash.slice(0, 16)}`,
          type: "image",
          page: figure.page,
          bbox: first.bbox ? [
            first.bbox[0] + (first.bbox[2] - first.bbox[0]) * cropBounds[0] / 1000,
            first.bbox[1] + (first.bbox[3] - first.bbox[1]) * cropBounds[1] / 1000,
            first.bbox[0] + (first.bbox[2] - first.bbox[0]) * cropBounds[2] / 1000,
            first.bbox[1] + (first.bbox[3] - first.bbox[1]) * cropBounds[3] / 1000,
          ] : undefined,
          asset: `assets/${filename}`,
          sha256: hash,
        } });
        continue;
      }
      const scan = !selected.length;
      if (scan ? figure.bbox.length !== 4 : first?.type !== "drawing" || figure.bbox.length !== 0)
        throw new Error("Codex returned an invalid image region.");
      const groups = path.join(staging, `figure-${index}.json`);
      await fs.writeFile(groups, JSON.stringify(scan
        ? [{ key: String(index), page: figure.page, bbox: figure.bbox }] : [figure.elementIds]));
      const [rendered] = await renderSourceFigures(root, pdf, extraction, groups, scan);
      if (!rendered?.element) throw new Error(rendered?.error ?? "The source figure could not be rendered.");
      prepared.push({ target: figure.target, element: { ...rendered.element, page: figure.page } });
    }

    const body: string[] = [];
    const choices: Record<string, string> = {};
    const files = await Promise.all(prepared.map(async ({ target, element }) => {
      if (!element.asset || path.dirname(element.asset) !== "assets")
        throw new Error("Invalid extracted asset path.");
      const bytes = await fs.readFile(path.join(extraction, element.asset));
      const hash = createHash("sha256").update(bytes).digest("hex");
      if (hash !== element.sha256) throw new Error("Extracted source image failed verification.");
      const size = nativeImage.createFromBuffer(bytes).getSize();
      const display = pdfArtworkDisplaySize(element.bbox, scanWidths.get(element.page)) ?? size;
      const displayWidth = display.width;
      const displayHeight = display.height;
      const registered = await registerSourceAsset(path.join(path.dirname(pdf), "source-extract"), bytes,
        { page: element.page, ...size, displayWidth, displayHeight, sourceElementIds: [element.id] },
        `q${String(route.question).padStart(3, "0")}-${target}`);
      const filename = path.basename(registered.asset);
      return { target, bytes, filename, displayWidth, displayHeight };
    }));
    if (cancelled()) throw new Error("AI request cancelled.");
    const assets = path.join(path.dirname(manifest), "assets");
    await fs.mkdir(assets, { recursive: true });
    for (const { target, bytes, filename, displayWidth, displayHeight } of files) {
      await fs.writeFile(path.join(assets, filename), bytes, { flag: "wx" }).catch(cause => {
        if (cause.code !== "EEXIST") throw cause;
      });
      const reference = formatImageAssetReference({ path: filename, width: displayWidth, height: displayHeight, customSize: true });
      if (target === "body") body.push(reference);
      else choices[target] = reference;
    }
    log(`Prepared ${files.length} source images for the question draft.`);
    const aiResponse = [output.explanation?.trim(), `Prepared ${files.length} corrected image${files.length === 1 ? "" : "s"} from the source artwork.`]
      .filter(Boolean).join("\n\n");
    return { correctChoice: "", correctValue: "", explanation: { en: "", vi: "" }, model: result.model, aiResponse,
      imageRevision: { ...(body.length ? { body } : {}), choices, imageOnly: true } };
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
}
