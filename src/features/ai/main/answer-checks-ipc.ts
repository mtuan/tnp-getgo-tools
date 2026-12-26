import type { IpcMain } from "electron"
import type { AiMigrationJobManager } from "./ai-migration-jobs.js"
import { parseAnswerCheckRequest } from "./answer-check-jobs.js"
import { applyAnswerVersion, loadQuizAnswerChecks, type AnswerCheckTarget } from "./answer-check-store.js"

const idPattern = /^[a-z0-9][a-z0-9_-]*$/i

function parseTarget(value: unknown): AnswerCheckTarget & Record<string, unknown> {
  const input = value && typeof value === "object" ? value as Record<string, unknown> : {}
  const { topicId, quizId } = input
  if (typeof topicId !== "string" || !idPattern.test(topicId) || typeof quizId !== "string" || !idPattern.test(quizId))
    throw new Error("Invalid quiz.")
  return { ...input, topicId, quizId }
}

export function registerAnswerChecksIpc(ipcMain: IpcMain, jobs: AiMigrationJobManager, repositoryRoot: () => Promise<string>) {
  ipcMain.handle("ai-migration:check-answers:start", (_event, input: unknown) =>
    jobs.startAnswerChecks(parseAnswerCheckRequest(input)))
  ipcMain.handle("answer-checks:load", async (_event, input: unknown) =>
    loadQuizAnswerChecks(await repositoryRoot(), parseTarget(input)))
  ipcMain.handle("answer-checks:apply", async (_event, input: unknown) => {
    const { topicId, quizId, questionId, versionId, revision } = parseTarget(input)
    if (typeof questionId !== "string" || !idPattern.test(questionId) || typeof versionId !== "string" || !idPattern.test(versionId)
      || typeof revision !== "string" || !revision)
      throw new Error("Invalid answer version.")
    return applyAnswerVersion(await repositoryRoot(), { topicId, quizId }, questionId, versionId, revision)
  })
}
