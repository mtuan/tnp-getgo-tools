import type { DynamicQuestionAiJob, QuizQuestionRecord } from "../../../shared/domain/models.js"
import { contentQuizManifestPath } from "../../topics/repository/content-v2-repository.js"
import { withGroupedContentV3 } from "../../topics/repository/content-source.js"
import type { AiMigrationRuntime } from "./ai-migration-runner.js"

/** A result that a check refused in a quiz-wide job, for the question's own AI conversation. */
export interface RejectedHandOff {
  /** The quiz-wide job. */
  jobId: string
  route: string
  manifestPath: string
  /** The question as the job left it. */
  question: QuizQuestionRecord
  context: Record<string, unknown>
  instructions: string
  operation: "answer" | "fix"
  /** Left out when the job had nothing refused: an older one for the question is removed. */
  outcome?: Pick<DynamicQuestionAiJob, "result" | "rejected" | "previewConflicts" | "draftStatus">
}

/** Hands a question's refused result over, or clears an older one. A failure here never fails the question itself. */
export async function handOffRejected(runtime: AiMigrationRuntime, root: string, target: { topicId: string; quizId: string; title: string }, questionId: string,
  item: Pick<RejectedHandOff, "question" | "instructions" | "operation" | "outcome">) {
  if (!runtime.handOffRejected) return
  try {
    const route = `/v2/topics/content-v3/${target.topicId}/quizzes/${target.quizId}/${questionId}`
    await runtime.handOffRejected({ ...item,
      route: item.operation === "fix" ? `${route}/dynamic` : route,
      manifestPath: await withGroupedContentV3(root, async () => contentQuizManifestPath(root, target.topicId, target.quizId)),
      context: { topicId: target.topicId, quizId: target.quizId, title: target.title,
        ...(item.operation === "fix" ? { dynamicCodeConversation: true } : { conversationMode: true }) },
    })
  } catch (cause) {
    console.error("Could not keep a refused AI result", cause)
  }
}
