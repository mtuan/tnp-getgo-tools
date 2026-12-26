import { z } from "zod";
import type { ContestQuizQuestionRecord, QuizQuestionRecord, StaticQuestionAnswerResult } from "../../../shared/domain/models.js";
import { staticLatexFields } from "../../quiz-editor/domain/static-latex-fields.js";
import { staticLatexCommand } from "../domain/conversation-commands.js";
import { checkLatexProposal, latexEditsSchema, removedBodyImagesSchema } from "../domain/latex-proposal.js";
import type { CliAiProvider } from "./cli-ai-provider.js";

const editSchema = z.object({ id: z.string(), text: z.string() });

export async function formatStaticQuestionLatex(
  provider: CliAiProvider,
  question: QuizQuestionRecord,
  instructions: string,
  imagePaths: string[] = [],
  locale?: unknown,
): Promise<StaticQuestionAnswerResult> {
  const originals = staticLatexFields(question as ContestQuizQuestionRecord);
  const bodyImages = (Array.isArray(question.image_datas) ? question.image_datas : [])
    .filter((image): image is string => typeof image === "string" && image.startsWith("asset:"));
  const response = await provider.generate({
    promptCacheKey: "getgo-format-static-latex-v1",
    systemPrompt: staticLatexCommand.instruction,
    payload: {
      task: "format-static-latex",
      currentDate: new Date().toISOString().slice(0, 10),
      administratorInstructions: instructions,
      question: { fields: [...originals].map(([id, { text }]) => ({ id, text })), ...(bodyImages.length ? { bodyImages } : {}) },
      context: { sourceOnly: true, ...(imagePaths.length ? { imagePaths } : {}) },
    },
    outputSchema: {
      type: "object", additionalProperties: false, required: ["reply", "edits", "removedBodyImages"],
      properties: {
        reply: { type: ["string", "null"] },
        removedBodyImages: removedBodyImagesSchema,
        edits: latexEditsSchema,
      },
    },
  });
  const { edits, reply, removedBodyImages } = z.object({
    edits: z.array(editSchema), reply: z.string().trim().nullish(), removedBodyImages: z.array(z.string()).nullish(),
  }).parse(response.output);
  const { latexNotes = [], ...checked } = checkLatexProposal(question, { edits, removedBodyImages }, locale);
  return {
    ...checked,
    ...(latexNotes.length ? { latexNotes } : {}),
    aiResponse: [reply, ...latexNotes].filter(Boolean).join("\n\n") || undefined,
    correctChoice: "", correctValue: "", explanation: { en: "", vi: "" }, model: response.model,
  };
}
