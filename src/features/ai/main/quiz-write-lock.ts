const queues = new Map<string, Promise<unknown>>()

/**
 * Runs read-modify-save steps of one quiz one after another. Parallel answer checks reload a question and its quiz
 * before saving, so holding this lock across that window keeps one save from overwriting another's quiz update.
 */
export function withQuizWriteLock<T>(topicId: string, quizId: string, operation: () => Promise<T>): Promise<T> {
  const key = `${topicId}/${quizId}`
  const previous = queues.get(key) ?? Promise.resolve()
  const current = previous.catch(() => undefined).then(operation)
  queues.set(key, current)
  void current.finally(() => { if (queues.get(key) === current) queues.delete(key) }).catch(() => undefined)
  return current
}
