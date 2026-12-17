import type { BackgroundJob } from "../../../shared/domain/models.js";
import type { ContentV2PublishTargetState, ContentV2TopicPublishTargetState } from "../../topics/domain/content-v2-publish-state.js";

/**
 * "Bài thi V2": Content V3 topics sent to Firebase in the V2 data format (getgo-content-v2 catalog, quizzes,
 * questions, assets and getgo-marketplace-topics), by the same code that publishes content-v2, so web and app
 * versions that read V2 data keep working. V3 folders above a topic do not exist in V2: topics are flat.
 */
export type V2FormatTarget = "development" | "production";

export type V2FormatTopicStatus = "needs-sync" | "synced" | "not-ready" | "unlisted";

export interface V2FormatTopicRow {
  id: string;
  title: string;
  /** The V3 folders above the topic ("IKMC"), for reading only. */
  folder: string;
  /** The topic's V3 content path, for opening it. */
  path: string;
  readyQuizzes: number;
  totalQuizzes: number;
  /** Fully reviewed quizzes whose content changed since their last V2 sync (or never synced). */
  pendingQuizzes: number;
  /** The topic's own info (title, icon, marketplace) changed since its last V2 sync. */
  topicChanged: boolean;
  status: V2FormatTopicStatus;
  deployedAt: string | null;
  deployedFrom: string | null;
  /** A content-v2 topic with the same ID exists: syncing replaces its V2 data. */
  replacesV2Topic: boolean;
}

export interface V2FormatDeployState {
  target: V2FormatTarget;
  projectId: string;
  signedInAs: string | null;
  topics: V2FormatTopicRow[];
}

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
  /** V3 topics against the V2 sync state in git. Never reads Firebase. */
  getV2FormatDeployState(target: V2FormatTarget): Promise<V2FormatDeployState>;
  /** Starts a V2 sync job for the given topics (all that need it when null), or returns the one already running. */
  deployV2Format(target: V2FormatTarget, topicIds: string[] | null): Promise<BackgroundJob>;
}
