import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js";
import { inlineImageAssetReferences } from "../../../shared/domain/inline-image-asset.js";
import type { ContestQuizQuestionRecord, QuizQuestionRecord, StaticQuestionAnswerResult } from "../../../shared/domain/models.js";
import { staticLatexFields } from "../../quiz-editor/domain/static-latex-fields.js";
import { checkLatexFields, latexImagesResult, type LatexTextField } from "./latex-question-text.js";

/** What the AI returns for a LaTeX conversion, in /latex, the quiz-wide job and the PDF import alike. */
export interface LatexProposal { edits: Array<{ id: string; text: string }>; removedBodyImages?: string[] | null }

export const latexEditsSchema = {
  type: "array",
  items: {
    type: "object", additionalProperties: false, required: ["id", "text"],
    properties: { id: { type: "string" }, text: { type: "string" } },
  },
};
export const removedBodyImagesSchema = {
  type: "array", items: { type: "string" },
  description: "The body image references that your edits replaced with LaTeX in every language; otherwise empty.",
};

const fieldLabel = (id: string) => id.replace(/^text_en/, "English text").replace(/^text_vn/, "Vietnamese text")
  .replace(/^choices\./, "choice ").replace(/^choices_vn\./, "Vietnamese choice ").replace("explanation.en", "English explanation").replace("explanation.vi", "Vietnamese explanation")
  .replace(/ text\.(\d+)$/, (_, line: string) => ` text, line ${Number(line) + 1}`);

/** Checks a proposal against the question and keeps the edits that only change presentation. */
export function checkLatexProposal(question: QuizQuestionRecord, proposal: LatexProposal, locale?: unknown): Pick<StaticQuestionAnswerResult, "latexImages" | "latexNotes" | "rejected"> & { latexRevision: LatexProposal["edits"] } {
  const originals = staticLatexFields(question as ContestQuizQuestionRecord);
  const updates = new Map<string, string>();
  for (const { id, text } of proposal.edits) {
    if (!originals.has(id) || updates.has(id)) throw new Error(`LaTeX proposal contains an invalid or duplicate field: ${id}`);
    updates.set(id, text);
  }
  const pathOf = (reference: string) => imageAssetPath(reference) ?? reference;
  const images = (text: string) => JSON.stringify(inlineImageAssetReferences(text).map(pathOf));
  const fields = [...originals].flatMap(([id, { text: original }]): LatexTextField[] => {
    const updated = updates.get(id) ?? original;
    // The wording of an explanation is the AI's own, so only its images are checked.
    if (id.startsWith("explanation.") && images(original) === images(updated)) return [];
    const language = /^text_en(?:\.|$)/.test(id) ? "en" : /^text_vn(?:\.|$)/.test(id) ? "vi" : undefined;
    return [{ id, label: fieldLabel(id), language, original, updated }];
  });
  const removedPaths = new Set((proposal.removedBodyImages ?? []).map(pathOf));
  const body = (Array.isArray(question.image_datas) ? question.image_datas : []).filter((image): image is string => typeof image === "string");
  const check = checkLatexFields(fields, body.map(pathOf).filter(image => removedPaths.has(image)), locale);
  // The whole proposal, for a person to apply anyway. An edit that shows an image the question does not have can't be used.
  const known = new Set([...body.map(pathOf), ...[...originals.values()].flatMap(({ text }) => inlineImageAssetReferences(text).map(pathOf))]);
  const whole = proposal.edits.filter(({ id, text }) => text !== originals.get(id)!.text
    && inlineImageAssetReferences(text).every(reference => known.has(pathOf(reference))));
  const left = body.filter(image => !removedPaths.has(pathOf(image)));
  const refusedEdits = whole.some(({ id }) => check.refused.has(id)) || check.bodyKept;
  return {
    ...(refusedEdits && whole.length ? { rejected: { reasons: check.reasons, result: {
      latexRevision: whole, ...(left.length === body.length ? {} : { latexImages: { body: left } }),
      correctChoice: "", correctValue: "", explanation: { en: "", vi: "" }, model: "",
    } } } : {}),
    latexRevision: proposal.edits.filter(({ id, text }) => !check.refused.has(id) && text !== originals.get(id)!.text),
    ...latexImagesResult(question, check),
    ...(check.notes.length ? { latexNotes: check.notes } : {}),
  };
}
