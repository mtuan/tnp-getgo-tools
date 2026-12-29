import { z } from "zod"
import type { CliAiProvider } from "./cli-ai-provider.js"

export interface SymbolCheckInput {
  questions: Array<{ id: string; fields: Record<string, string>; storedText: string; problems?: string[] }>
  /** One picture for each page number in `pages`, in the same order. */
  imagePaths: string[]
  pages: number[]
}

const resultSchema = z.object({ questions: z.array(z.object({
  id: z.string(), mismatch: z.string(), answerAffected: z.boolean(),
  edits: z.array(z.object({ id: z.string(), text: z.string() })),
})) })
export type SymbolCheckResult = z.infer<typeof resultSchema>["questions"][number]

/** Compares saved questions with the pages they came from. The rules are in the getgo-ai import module, "Correcting symbols". */
export async function checkQuestionSymbols(provider: CliAiProvider, input: SymbolCheckInput): Promise<SymbolCheckResult[]> {
  const { imagePaths, pages, questions } = input
  const response = await provider.generate({
    promptCacheKey: "getgo-pdf-symbols-v1",
    systemPrompt: [
      "Compare each saved question in context.questions with the printed page and correct only wrong, missing or unreadable symbols, following “Correcting symbols”.",
      "The attached pictures are the PDF pages listed in context.pages, in that order. context.questions[].id is the question number (q13 is question 13). storedText is the PDF's own hidden text, which may be wrong.",
      "Return one result for every question, in input order. edits lists only the fields to change, by their key in fields, each with its complete corrected text. mismatch names what was wrong, for example “3=? is printed as 3¹⁰”. For a question that matches the page, return an empty mismatch and no edits.",
      "answerAffected is true only when a correction changes what the question asks or a value needed to solve it, so its saved answer or explanation may be wrong.",
      "Do not solve the questions. When a question has problems, your previous correction could not be used for those reasons.",
    ].join(" "),
    payload: {
      task: "check-question-symbols",
      currentDate: new Date().toISOString().slice(0, 10),
      administratorInstructions: "",
      context: { sourceOnly: true, imagePaths, pages, questions },
    },
    outputSchema: {
      type: "object", additionalProperties: false, required: ["questions"],
      properties: { questions: { type: "array", items: {
        type: "object", additionalProperties: false, required: ["id", "mismatch", "answerAffected", "edits"],
        properties: {
          id: { type: "string" }, mismatch: { type: "string" }, answerAffected: { type: "boolean" },
          edits: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "text"],
            properties: { id: { type: "string" }, text: { type: "string" } } } },
        },
      } } },
    },
  })
  const results = resultSchema.parse(response.output).questions
  const missing = questions.filter(question => !results.some(result => result.id === question.id))
  if (missing.length) throw new Error(`The AI did not check ${missing.map(question => question.id).join(", ")}.`)
  return results
}
