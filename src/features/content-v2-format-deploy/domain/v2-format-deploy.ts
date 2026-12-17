import type { BackgroundJob } from "../../../shared/domain/models.js";
import type { ContentV3DeployScope, ContentV3DeployState, ContentV3QuizPreview } from "../../content-v3-deploy/domain/content-v3-deploy.js";
import type { ContentV2PublishTargetState, ContentV2TopicPublishTargetState } from "../../topics/domain/content-v2-publish-state.js";

/**
 * "Bài thi V2": Content V3 topics sent to Firebase in the V2 data format (getgo-content-v2 catalog, quizzes,
 * questions, assets and getgo-marketplace-topics), by the same code that publishes content-v2, so web and app
 * versions that read V2 data keep working. V3 folders above a topic do not exist in V2: topics are flat.
 */
export type V2FormatTarget = "development" | "staging" | "production";

/** What one topic's V2 sync left on Firebase, tracked in git (configs/deploys/<target>/deploy-state/content-v2). */
export interface V2FormatTopicStateFile {
  topicId: string;
  deployedAt: string;
  deployedFrom: string;
  /** The V3 scan's hash of the topic's info when it was synced. */
  sourceHash: string;
  /** The same record the content-v2 publish keeps for a topic (documents and topic assets on Firebase). */
  topic: ContentV2TopicPublishTargetState | null;
  quizzes: Record<string, {
    /** The V3 scan's hash of the quiz (info and content) when it was synced. */
    sourceHash: string;
    /** The same record the content-v2 publish keeps for a quiz, so later syncs only send what changed. */
    state: ContentV2PublishTargetState;
  }>;
}

export interface V2FormatDeployDesktopApi {
  /** The same state Bài thi V3 shows, with the V2 sync status. From the sync state in git; never reads Firebase. */
  getV2FormatDeployState(target: V2FormatTarget): Promise<ContentV3DeployState>;
  /** Starts a V2 sync job for the scope (the scopes Bài thi V3 uses), or returns the one already running. */
  deployV2Format(target: V2FormatTarget, scope: ContentV3DeployScope): Promise<BackgroundJob>;
  /** Compares each synced quiz's V2 document with the sync state in git; differing quizzes show as changed on Firebase. */
  verifyV2Format(target: V2FormatTarget): Promise<ContentV3DeployState>;
  /** A synced quiz as V2 readers load it from Firebase, in the same shape as the Bài thi V3 preview. */
  previewV2FormatQuiz(target: V2FormatTarget, quizId: string): Promise<ContentV3QuizPreview>;
}
