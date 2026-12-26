import type { CompetitionQuestionV2 } from "../../topics/domain/content-v2.js"

/** Writes or clears a job's line in the note of a question's Static or Dynamic panel, leaving a person's own note in place. */
export function withJobPanelNote(question: CompetitionQuestionV2, stage: "static" | "dynamic", prefix: string, note: string | undefined): Pick<CompetitionQuestionV2, "aiInstruction"> {
  const current = question.aiInstruction?.panelNotes?.[stage]?.trim() ?? ""
  const personal = current.split("\n").filter(line => line.trim() && !line.startsWith(prefix)).join("\n")
  const text = [personal, note ? `${prefix} ${note}` : ""].filter(Boolean).join("\n")
  if (text === current) return { aiInstruction: question.aiInstruction }
  const panelNotes = { ...question.aiInstruction?.panelNotes, [stage]: text || undefined }
  const next = { ...question.aiInstruction, panelNotes, updatedAt: new Date().toISOString() }
  const empty = !next.text && !next.ignoreImage && !next.fixTranslation && !next.useLatex && !panelNotes.static?.trim() && !panelNotes.dynamic?.trim()
  return { aiInstruction: empty ? undefined : next as CompetitionQuestionV2["aiInstruction"] }
}
