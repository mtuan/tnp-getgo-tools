import { mathTextSourceRanges } from "@tnp/getgo-logics/quiz-builder";
import { z } from "zod";
import type { ContestQuizQuestionRecord, QuizQuestionRecord, StaticQuestionAnswerResult } from "../../../shared/domain/models.js";
import { inlineImageAssetReferences } from "../../../shared/domain/inline-image-asset.js";
import { staticLatexFields } from "../../quiz-editor/domain/static-latex-fields.js";
import { staticLatexCommand } from "../domain/conversation-commands.js";
import type { CliAiProvider } from "./cli-ai-provider.js";

const editSchema = z.object({ id: z.string(), text: z.string() });

export async function formatStaticQuestionLatex(
  provider: CliAiProvider,
  question: QuizQuestionRecord,
  instructions: string,
): Promise<StaticQuestionAnswerResult> {
  const originals = staticLatexFields(question as ContestQuizQuestionRecord);
  const response = await provider.generate({
    promptCacheKey: "getgo-format-static-latex-v1",
    systemPrompt: staticLatexCommand.instruction,
    payload: {
      task: "format-static-latex",
      currentDate: new Date().toISOString().slice(0, 10),
      administratorInstructions: instructions,
      question: { fields: [...originals].map(([id, { text }]) => ({ id, text })) },
      context: { sourceOnly: true },
    },
    outputSchema: {
      type: "object", additionalProperties: false, required: ["reply", "edits"],
      properties: {
        reply: { type: ["string", "null"] },
        edits: {
          type: "array",
          items: {
            type: "object", additionalProperties: false, required: ["id", "text"],
            properties: { id: { type: "string" }, text: { type: "string" } },
          },
        },
      },
    },
  });
  const { edits, reply } = z.object({ edits: z.array(editSchema), reply: z.string().trim().nullish() }).parse(response.output);
  const seen = new Set<string>();
  const latexRevision = edits.filter(({ id, text }) => {
    const original = originals.get(id)?.text;
    if (original === undefined || seen.has(id)) throw new Error(`LaTeX proposal contains an invalid or duplicate field: ${id}`);
    seen.add(id);
    if (original === text) return false;
    const math = (value: string) => mathTextSourceRanges(value).map(({ start, end }) => value.slice(start, end));
    const updatedMath = math(text);
    const references = (value: string) => [inlineImageAssetReferences(value), value.match(/asset:[^\s)]+/g) ?? []];
    if (!updatedMath.length || JSON.stringify(updatedMath) === JSON.stringify(math(original))
      || JSON.stringify(references(original)) !== JSON.stringify(references(text)))
      throw new Error(`LaTeX proposal must add renderable math and preserve image references in ${id}.`);
    return true;
  });
  return {
    latexRevision, aiResponse: reply || undefined,
    correctChoice: "", correctValue: "", explanation: { en: "", vi: "" }, model: response.model,
  };
}
