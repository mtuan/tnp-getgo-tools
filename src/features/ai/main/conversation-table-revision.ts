import { z } from "zod";
import type { QuizQuestionRecord, StaticQuestionAnswerResult } from "../../../shared/domain/models.js";
import { useTableCommand } from "../domain/conversation-commands.js";
import { RejectedProposalError } from "../domain/rejected-proposal.js";
import type { CliAiProvider } from "./cli-ai-provider.js";

const separator = /^\|(?:[ \t]*:?-+:?[ \t]*\|)+$/;
const border = /^<!--\s*table-border:\s*(?:none|solid|dashed|dotted|double)\s*-->$/;
const wording = (value: unknown): string => Array.isArray(value) ? value.join("\n") : String(value ?? "");

function wordingWithoutTableMarkup(value: string): string {
  return value.split(/\r?\n/).map(line => {
    const trimmed = line.trim();
    if (separator.test(trimmed) || border.test(trimmed)) return "";
    return trimmed.startsWith("|") && trimmed.endsWith("|")
      ? trimmed.replace(/(?<!\\)\|/g, " ").replace(/\\\|/g, "|")
      : line;
  }).join(" ").replace(/\s+/g, " ").trim();
}

export async function formatStaticQuestionTable(
  provider: CliAiProvider,
  question: QuizQuestionRecord,
  instructions: string,
): Promise<StaticQuestionAnswerResult> {
  const originals = { en: wording(question.text_en), vi: wording(question.text_vn) };
  const response = await provider.generate({
    promptCacheKey: "getgo-format-static-table-v1",
    systemPrompt: useTableCommand.instruction,
    payload: { task: "format-static-table", currentDate: new Date().toISOString().slice(0, 10),
      administratorInstructions: instructions, question: originals, context: { sourceOnly: true } },
    outputSchema: {
      type: "object", additionalProperties: false, required: ["reply", "en", "vi"],
      properties: {
        reply: { type: ["string", "null"], description: "Optional short note about the formatting." },
        en: { type: ["string", "null"] }, vi: { type: ["string", "null"] },
      },
    },
  });
  const proposed = z.object({ reply: z.string().trim().nullish(), en: z.string().nullable(), vi: z.string().nullable() }).parse(response.output);
  const result = (revision: NonNullable<StaticQuestionAnswerResult["tableRevision"]>): StaticQuestionAnswerResult => ({
    tableRevision: revision, aiResponse: proposed.reply || undefined, correctChoice: "", correctValue: "",
    explanation: { en: "", vi: "" }, model: response.model });
  const whole: NonNullable<StaticQuestionAnswerResult["tableRevision"]> = {};
  let changed = false;
  const tableRevision: NonNullable<StaticQuestionAnswerResult["tableRevision"]> = {};
  for (const locale of ["en", "vi"] as const) {
    const value = proposed[locale]?.trim();
    if (!value || value === originals[locale].trim()) continue;
    const lines = value.split(/\r?\n/);
    const hasTable = lines.some((line, index) => separator.test(line.trim())
      && /^\|.+\|$/.test(lines[index + 1]?.trim() ?? ""));
    if (!hasTable) throw new Error("The table proposal has no table. Try /use-table again.");
    whole[locale] = value;
    if (wordingWithoutTableMarkup(value) !== wordingWithoutTableMarkup(originals[locale])) { changed = true; continue; }
    tableRevision[locale] = value;
  }
  if (changed) {
    const message = "The table proposal changed the question content. Try /use-table again.";
    throw new RejectedProposalError(message, { reasons: [message], result: result(whole) });
  }
  return result(tableRevision);
}
