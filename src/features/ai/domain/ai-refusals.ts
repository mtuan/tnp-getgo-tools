/** Refusals in a row, for the same reason, after which a bulk job stops instead of sending every other question. */
export const maxRefusalsInARow = 3

/** Why an AI provider's safety check refused a request, or undefined for any other error. */
export function aiRefusalReason(message: string): string | undefined {
  if (!/safeguards flagged this message|(?:violate|against) (?:our|openai's|anthropic's) (?:acceptable )?usage polic/i.test(message)) return undefined
  return message.match(/Details:\s*`?\[([\w-]+)\]/)?.[1] ?? "usage policy"
}

/** Counts refusals in a row for the same reason. Any other result, solved or failed, starts the count again. */
export class RefusalStreak {
  reason?: string
  questions: string[] = []

  /** Returns true when the job should stop. */
  add(questionId: string, message?: string): boolean {
    const reason = message === undefined ? undefined : aiRefusalReason(message)
    if (reason === undefined || reason !== this.reason) this.questions = []
    this.reason = reason
    if (reason !== undefined) this.questions.push(questionId)
    return this.questions.length >= maxRefusalsInARow
  }
}

/** Stops a bulk job. The first line is what `classifyAiProviderFailure` recognizes and shows in the person's language. */
export class AiRefusedError extends Error {
  constructor(provider: string | undefined, reason: string, count: number, original: string) {
    super(`${provider ?? "AI"} has refused ${count} questions in a row (${reason}). The job stopped early and the remaining questions were not sent.\n\n${original}`)
  }
}
