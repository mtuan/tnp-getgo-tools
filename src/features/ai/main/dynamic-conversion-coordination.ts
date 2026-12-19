import type { AiMigrationJob } from "../../../shared/domain/models.js"

const questionQueues = new Map<string, Promise<unknown>>()

/** Hold the question through generation and progress recording, independently of the quiz save lock. */
export function withConversionQuestionLock<T>(root: string, questionKey: string, run: () => Promise<T>): Promise<T> {
  const key = JSON.stringify([root, questionKey])
  const previous = questionQueues.get(key) ?? Promise.resolve()
  const current = previous.catch(() => undefined).then(run)
  questionQueues.set(key, current)
  void current.finally(() => {
    if (questionQueues.get(key) === current) questionQueues.delete(key)
  }).catch(() => undefined)
  return current
}

export function overlappingConversionHandled(job: AiMigrationJob, jobs: readonly AiMigrationJob[], questionKey: string): boolean {
  return jobs.some(other => other.id !== job.id
    && other.scope === "convert-dynamic"
    && other.manifestPath === job.manifestPath
    // Explicit retries are new jobs. A prior job that finished before their creation must not block them.
    && (!other.finishedAt || Date.parse(other.finishedAt) >= Date.parse(job.createdAt))
    && Array.isArray(other.context.convertDone)
    && other.context.convertDone.includes(questionKey))
}
