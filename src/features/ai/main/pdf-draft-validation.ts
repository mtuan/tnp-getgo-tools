import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { contentV2QuestionSchema, contentV2QuizSchema } from "../../topics/domain/content-v2.js";
import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js";
import { pdfTranscribedVersion } from "./pdf-latex-conversion.js";
import { needsPdfSourceReview, pdfSourceReviewPrefix, pdfTranscriptionMatches } from "./pdf-import-tolerance.js";

const readJson = async (file: string) => JSON.parse(await fs.readFile(file, "utf8"));

interface DraftSourceElement {
  id: string;
  text?: string;
  type?: string;
  derivedFrom?: string[];
  bbox?: number[];
  page?: number;
  asset?: string;
  sha256?: string;
  role?: string;
}

export async function verifyPdfDraftSource(directory: string, questionIds: string[]) {
  const extraction = path.join(directory, "source-extract");
  const [pdf, document, mapping] = await Promise.all([
    fs.readFile(path.join(directory, "source.pdf")),
    readJson(path.join(extraction, "document.json")) as Promise<{
      source: { sha256: string }; pages: Array<{ elements: DraftSourceElement[] }>;
    }>,
    readJson(path.join(extraction, "question-map.json")) as Promise<{
      questions: Array<{ questionId: string; elementIds: string[] }>;
    }>,
  ]);
  if (hash(pdf) !== document.source.sha256)
    throw new Error("The final extraction differs from the selected PDF. No quiz was saved.");
  const extracted = new Map(document.pages.flatMap(page => page.elements).map(element => [element.id, element]));
  const mapped = new Map(mapping.questions.map(item => [item.questionId, item.elementIds]));
  const needsReview: string[] = [];
  for (const id of questionIds) {
    const question = await readJson(path.join(directory, "questions", `${id}.json`));
    const ids = mapped.get(id) ?? [];
    const elements = ids.map(elementId => extracted.get(elementId));
    // Math and formula pictures that the import wrote as LaTeX are verified in their transcribed form.
    const transcribed = pdfTranscribedVersion(question);
    const choices = Object.values(transcribed.answer?.choices ?? {}).map(String);
    const scanned = elements.some(element => element?.role === "scanned-page");
    const text = transcribed.text?.en ?? "";
    const references = draftImageReferences(transcribed.text, transcribed.assets, choices);
    if (!ids.length && !text && !references.size && !choices.some(Boolean)) continue;
    if (elements.some(element => !element)
      || (ids.length > 0 && JSON.stringify(ids) !== JSON.stringify(question.sourceContent?.elements?.map((element: DraftSourceElement) => element.id))))
      throw new Error(`Source provenance mismatch in final question ${id}. No quiz was saved.`);
    if (needsPdfSourceReview(question)) needsReview.push(id);
    else if (!scanned && !pdfTranscriptionMatches(text, choices, elements.map(element => element?.text ?? "").join("\n"),
      Number(/^q(\d+)/.exec(id)?.[1]), elements.filter((element): element is DraftSourceElement => Boolean(element)))) {
      const feedback = question.feedback ?? {};
      const note = `${pdfSourceReviewPrefix} the wording or choices could not be verified against the mapped PDF elements.`;
      const file = path.join(directory, "questions", `${id}.json`);
      const temporary = file + ".source-review.tmp";
      await fs.writeFile(temporary, JSON.stringify({ ...question, status: "draft",
        feedback: { ...feedback, issues: [...new Set([...(feedback.issues ?? []), "wrong-question"])],
          note: [feedback.note, note].filter(Boolean).join(" "), updatedAt: new Date().toISOString() },
      }, null, 2) + "\n");
      await fs.rename(temporary, file);
      needsReview.push(id);
    }
    assertMappedPdfArtwork(id, elements.filter((element): element is DraftSourceElement => Boolean(element)), references);
    const images = new Map(elements.flatMap(element => element?.asset && element.sha256
      ? [[path.basename(element.asset), element.sha256]] : []));
    for (const asset of references) {
      const bytes = asset === path.basename(asset) && asset !== "." && asset !== ".."
        ? await fs.readFile(path.join(directory, "assets", asset)).catch(() => null) : null;
      const sha256 = bytes && hash(bytes);
      const verifiedLegacyCrop = scanned && sha256 && asset === `legacy-crop-${sha256.slice(0, 24)}.png`;
      if (!sha256 || (images.get(asset) !== sha256 && !verifiedLegacyCrop))
        throw new Error(`Figure ${asset} in ${id} does not match its mapped PDF artwork. No quiz was saved.`);
    }
  }
  return needsReview;
}

/** Require a saved image, or its verified replacement, for each mapped artwork element. */
function assertMappedPdfArtwork(id: string, elements: DraftSourceElement[], references: Set<string>) {
  const artwork = elements.filter(element => element.type === "image" && element.asset
    && element.role !== "scanned-page" && element.role !== "bitmap-fragment");
  const pictured = new Set(artwork.filter(element => references.has(path.basename(element.asset!)))
    .flatMap(element => [element.id, ...(element.derivedFrom ?? [])]));
  const missing = artwork.filter(element => !pictured.has(element.id));
  if (missing.length)
    throw new Error(`Mapped PDF artwork missing from ${id}: ${missing.map(element => element.id).join(", ")}. No quiz was saved.`);
}

const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

function draftImageReferences(text: Record<string, string> | undefined, assets: unknown, choices: string[]) {
  // A choice can hold a picture beside its words, such as "tomato slices ![Figure](asset:…)".
  const inline = [...Object.values(text ?? {}), ...choices].flatMap(value => typeof value === "string"
    ? [...value.matchAll(/!\[[^\]]*\]\((asset:[^)]+)\)/g)].map(match => match[1]!) : []);
  return new Set([...inline, ...assetReferences(assets), ...assetReferences(choices)].map(imageAssetPath));
}

function assetReferences(value: unknown): string[] {
  if (typeof value === "string") return value.startsWith("asset:") ? [value] : [];
  if (Array.isArray(value)) return value.flatMap(assetReferences);
  if (value && typeof value === "object") return Object.values(value).flatMap(assetReferences);
  return [];
}

export async function validatePdfDraftQuiz(directory: string, questionIds: string[]) {
  const issues: string[] = [];
  let loadedQuestions = 0;
  try { contentV2QuizSchema.parse(JSON.parse(await fs.readFile(path.join(directory, "quiz.json"), "utf8"))); }
  catch (error) { issues.push(`quiz.json: ${error instanceof Error ? error.message : String(error)}`); }
  for (const id of questionIds) {
    try {
      const question = contentV2QuestionSchema.parse(JSON.parse(await fs.readFile(path.join(directory, "questions", `${id}.json`), "utf8")));
      loadedQuestions += 1;
      for (const reference of assetReferences(question)) {
        const asset = imageAssetPath(reference);
        if (!asset || asset !== path.basename(asset)) issues.push(`${id}: invalid asset reference ${reference}.`);
        else await fs.access(path.join(directory, "assets", asset)).catch(() => issues.push(`${id}: missing asset ${asset}.`));
      }
    } catch (error) { issues.push(`${id}: ${error instanceof Error ? error.message : String(error)}`); }
  }
  return { issues, loadedQuestions };
}
