import type { ManualFileFacts } from "../../features/topics/domain/contest-source-candidates.js";
import type { ContentV3FolderMetadataInput } from "../../features/topics/domain/content-v3-folder-metadata.js";
import type { ContentIcon } from "./content-icon.js";
import type { StartupEnvironmentDesktopApi } from "../../features/settings/domain/startup-environment.js"; import type { AvatarSetDesktopApi } from "../../features/avatar-sets/domain/avatar-set.js";
import type { ContentV3DeployDesktopApi } from "../../features/content-v3-deploy/domain/content-v3-deploy.js";
import type { MarketPreviewDesktopApi } from "../../features/market-preview/domain/market-catalog.js";
import type { V2FormatDeployDesktopApi } from "../../features/content-v2-format-deploy/domain/v2-format-deploy.js";
import type { ScreenshotManagerDesktopApi } from "../../features/screenshot-manager/domain/screenshot-project.js"; import type { DesignProjectsDesktopApi } from "../../features/design-projects/domain/design-project.js";
import type { AmcImportDesktopApi } from "../../features/amc-import/domain/amc-import.js";
import type { WebGitDesktopApi } from "../../features/deployment/domain/web-git.js";
import type { PdfSourceBundleDesktopApi } from "../../features/topics/domain/pdf-source-bundle.js";
import type { QuizExamSplitDesktopApi } from "../../features/topics/domain/quiz-exam-split.js";
import type { ContestCoverage, ContestCoverageConfig } from "../../features/topics/domain/contest-coverage.js";
import type { SavedQuizQuestion } from "../../features/quiz-editor/domain/saved-quiz-question.js";
import type { GetGoAccessPolicy } from "../../features/payment-packages/domain/access-policy.js";

export const contentStatuses = [
  "imported",
  "normalized",
  "generated",
  "reviewed",
  "validated",
  "published",
] as const;

export type ContentStatus = (typeof contentStatuses)[number]; export type DeploymentStatus =
  "not-built" | "not-uploaded" | "uploaded" | "outdated" | "unknown";
export type QuestionStorageVersion = "legacy" | "questions-v1";
export const quizTypes = [
  "contest",
  "alphabet",
  "pronunciation",
] as const;
export type QuizType = (typeof quizTypes)[number];
export type QuizSupportedLanguage = "en" | "vi";

export interface QuizManifest {
  schemaVersion: number;
  id: string;
  legacyId: string;
  contest: string;
  title?: string;
  icon?: string;
  type?: QuizType;
  language?: "en" | "vi";
  supportedLanguages?: QuizSupportedLanguage[];
  grade?: string | null;
  round?: string | null;
  year?: string | null;
  status: ContentStatus;
  source: { format: string; rawJsonSha256: string; quizTsSha256: string };
  quizBuilderApiVersion?: number;
  questionStorageVersion?: "questions-v1";
  publishedHash?: string;
  publishedAt?: string;
}

export interface QuizSummary {
  key: string;
  relativePath: string;
  manifestPath: string;
  id: string;
  src?: string;
  legacyId: string;
  contest: string;
  title: string;
  description?: string;
  icon?: ContentIcon;
  sharedCode?: string;
  type: QuizType;
  language?: "en" | "vi";
  supportedLanguages?: QuizSupportedLanguage[];
  grade: string | null;
  round: string | null;
  year: string | null;
  contentStatus: ContentStatus;
  deploymentStatus: DeploymentStatus;
  hasSourcePdf: boolean;
  hasRawJson: boolean;
  hasQuizTs: boolean;
  questionStorageVersion: QuestionStorageVersion;
  hasGeneratedArtifact: boolean;
  artifactHash: string | null;
  publishedHash: string | null;
  publishedAt: string | null; marketplace?: import("../../features/topics/domain/content-v2.js").MarketplaceTopicMetadataInput;
  /** Hash of the current sanitized file content. */
  localContentHash: string | null;
  questionCount: number | null;
  reviewedQuestionCount: number;
  dynamic?: boolean;
  deprecated?: boolean;
  migrationErrorCount: number;
  aiMigrationJob?: QuizAiMigrationJob | null;
  quizBuilderApiVersion: number | null;
  modifiedAt: string;
}

export interface FileLoadIssue {
  path: string;
  message: string;
}

export interface RepositoryViewData {
  repositoryPath: string;
  loadedAt: string;
  contests: ContestSummary[];
  quizzes: QuizSummary[];
  issues: FileLoadIssue[];
  contentV2: ContentV2Snapshot;
}

export interface ContentV3FolderMigrationPlan {
  required: boolean;
  topicCount: number;
  quizCount: number;
  bundleCount: number;
  actions: string[];
}

export interface ContentV3FolderMigrationResult extends ContentV3FolderMigrationPlan {
  backupPath: string;
  completedAt: string;
}

export interface ContentV2TopicSummary {
  id: string;
  parentTopicId?: string;
  folderConfiguration?: Record<string, unknown>;
  contestId?: string;
  src?: string;
  type: "competition" | "kid-learning";
  title: string;
  description: string;
  localizedTitle?: import("./localized-text.js").LocalizedText;
  localizedDescription?: import("./localized-text.js").LocalizedText;
  subjects: string[];
  grades: number[];
  icon?: ContentIcon;
  status: "draft" | "pending" | "reviewed" | "rejected";
  order: number;
  filePath: string;
  localHash: string;
  publishedHash: string | null;
  publishedAt: string | null;
  quizCount: number;
  questionCount?: number;
  staticReviewedQuestionCount?: number;
  dynamicReviewedQuestionCount?: number;
  subject?: string;
  rounds?: Array<{ id: string; title: string; localizedTitle?: import("./localized-text.js").LocalizedText }>;
  gradeGroups?: Array<{ id: string; title: string; localizedTitle?: import("./localized-text.js").LocalizedText; grades: number[] }>;
  supportedLanguages?: Array<"en" | "vi">;
  recommendedAgeRange?: { minimum: number; maximum: number };
  marketplace?: import("../../features/topics/domain/content-v2.js").MarketplaceTopicMetadataInput;
  marketplaceLocalHash?: string;
  marketplacePublishedHash?: string | null;
  marketplacePublishedAt?: string | null;
}

export interface MarketplaceTopicPublishResult {
  topicId: string;
  state: import("../../features/topics/domain/content-v2.js").MarketplaceTopicState;
  contentHash: string;
  publishedAt: string;
}

export interface MarketplaceStateUpdateResult {
  target: "topics" | "quizzes";
  topicId?: string;
  records: Array<{
    id: string;
    state: import("../../features/topics/domain/content-v2.js").MarketplaceTopicState;
    marketplace?: import("../../features/topics/domain/content-v2.js").MarketplaceTopicMetadataInput;
    marketplaceLocalHash?: string;
  }>;
}

export interface MarketplaceAccessManagementResult {
  content: ContentV2Snapshot;
  topicCount: number;
  topicsUpdated: number;
  quizzesUpdated: number;
}

export interface ContentV2QuizSummary {
  key: string;
  topicId: string;
  id: string;
  src?: string;
  type: "competition-paper" | "alphabet" | "spelling" | "pronunciation";
  title: string;
  description: string;
  icon?: ContentIcon;
  sharedCode: string;
  status: "draft" | "pending" | "reviewed" | "rejected";
  order: number;
  filePath: string;
  hasSourcePdf: boolean;
  localHash: string;
  publishedHash: string | null;
  publishedAt: string | null;
  publishContractStale?: boolean;
  publishStateDirty?: boolean;
  marketplace?: import("../../features/topics/domain/content-v2.js").MarketplaceTopicMetadataInput;
  questionCount: number;
  reviewedQuestionCount: number;
  staticReviewedQuestionCount?: number;
  dynamicReviewedQuestionCount?: number;
  dynamic: boolean;
  deprecated?: boolean;
  grade?: string;
  round?: string;
  year?: string;
  language?: "en" | "vi";
  supportedLanguages: QuizSupportedLanguage[];
}

export interface ContentV2QuestionSummary {
  key: string;
  topicId: string;
  quizId: string;
  id: string;
  src?: string;
  type: "competition-question" | "alphabet-letter" | "pronunciation-sound";
  order: number;
  status: "draft" | "pending" | "reviewed" | "rejected";
  filePath: string;
  localHash: string;
  label: string;
  category?: string;
  hasImages?: boolean;
  dynamic?: boolean;
  aiGenerated?: boolean;
  /** Left out of the Content V3 sync, and of the review counts. */
  syncIgnored?: true;
}

export interface ContentV2Snapshot {
  topics: ContentV2TopicSummary[];
  quizzes: ContentV2QuizSummary[];
  questions: ContentV2QuestionSummary[];
  issues: FileLoadIssue[];
}

export interface ContentV2RouteData {
  dataset?: "v3";
  repositoryPath: string;
  loadedAt: string;
  content: ContentV2Snapshot;
}

export interface QuizMigrationResult {
  snapshot: RepositoryViewData;
  migratedQuizIds: string[];
  failures: Array<{ quizId: string; message: string }>;
}

export interface ContestSettings {
  $schema?: string;
  $comment?: string;
  book: {
    code: string;
    src?: string;
    title: string;
    titleVi?: string;
    description?: string;
    descriptionVi?: string;
    subjects?: string[];
    supportedGrades?: number[];
    supportedLanguages?: QuizSupportedLanguage[];
    icon?: ContentIcon;
    /** Content V2 topic kind. Omitted by legacy contest settings. */
    topicType?: "competition" | "kid-learning";
    subject: number;
    isActive?: boolean;
  };
  rounds: Array<Record<string, unknown>>;
  grades: Array<Record<string, unknown>>;
  categories?: Array<Record<string, unknown>>;
  quizRules?: Array<Record<string, unknown>>;
}

export interface ContestSummary {
  id: string;
  title: string;
  description: string;
  subject: number;
  isActive: boolean;
  settingsPath: string;
  settings: ContestSettings;
}

export interface QuizCrudInput {
  id: string;
  src?: string;
  title: string;
  description?: string;
  subject?: string;
  icon?: ContentIcon;
  sharedCode?: string;
  type?: QuizType;
  language?: "en" | "vi";
  supportedLanguages?: QuizSupportedLanguage[];
  grade: string | null;
  round: string | null;
  year: string | null;
  status?: ContentStatus;
  quizBuilderApiVersion?: number;
}

export interface QuestionRecordBase extends Record<string, unknown> {
  question_no: number | string;
  src?: string;
  status?: string;
  /** @deprecated Legacy compatibility only. Use status. */
  verified?: boolean;
  feedback?: QuestionFeedback;
}

/** variants: generated random questions handed back when the input asked for sampleVariants. */
export type DynamicValidationResult = { status: "passed"; variants?: unknown[] } | { status: "error"; diagnostics: string[] };
export type DynamicValidationInput = { record: ContestQuizQuestionRecord; quizSharedCode: string; matchStaticExplanation?: boolean; requireExactOrigin?: boolean; ignoreExplanation?: boolean; requireMovingAnswer?: boolean; sampleVariants?: number };
export interface ContestQuizQuestionRecord extends QuestionRecordBase {
  /** The marks printed for the question. Only shown here: a save keeps the stored ones. */
  marks?: number;
  dynamicValidation?: DynamicValidationResult;
  type?: "question";
  reviewStages?: {
    static: boolean;
    dynamic: boolean;
  };
  staticReviewHistory?: Array<{
    id: string;
    changedAt: string;
    reviewedAt?: string;
    before: {
      category?: string;
      text: { en: string | string[]; vi?: string | string[] };
      assets: string[];
      answer: Record<string, unknown>;
      explanation?: { en?: string; vi?: string; images: string[] };
      solutions?: Array<Record<string, unknown>>;
    };
    after: {
      category?: string;
      text: { en: string | string[]; vi?: string | string[] };
      assets: string[];
      answer: Record<string, unknown>;
      explanation?: { en?: string; vi?: string; images: string[] };
      solutions?: Array<Record<string, unknown>>;
    };
  }>;
  category?: string;
  aiInstruction?: {
    panelNotes?: { static?: string; dynamic?: string };
    text?: string;
    ignoreImage?: boolean;
    useLatex?: boolean;
    /** Prefer existing static Vietnamese; translate only fields that are missing. */
    fixTranslation?: "static-first";
    updatedAt: string;
  };
  text_en?: unknown;
  text_vn?: unknown;
  action?: "generated";
  migrationError?: { stage: "origin-render"; message: string };
  authoringMode?: string;
  reference?: {
    questionNo: number;
  };
  /** `"context"`: a lead-in shared by later questions; text and images only (see shared-context.ts). */
  kind?: "context";
  /** A context question's own ID (what `contextRef` names); set on context questions only. */
  contextId?: string;
  /** The words printed in a context question's picture; players see only the picture. */
  contextTranscript?: { en: string; vi?: string };
  /** The ID of the context question this question uses. */
  contextRef?: string;
  /** Left out of the Content V3 sync, and not waited for in review counts. */
  syncIgnored?: true;
  advancedDynamic?: {
    paramsGeneratorTs: string;
    questionGeneratorTs: string;
    originParamsTs: string;
    explanationGeneratorTs: string;
    [key: string]: unknown;
  };
  aiResponse?: DynamicQuestionProposalResult & {
    generatedAt: string;
    processingTimeMs?: number;
  };
  aiFixHistory?: Array<
    DynamicQuestionFixResult & {
      generatedAt: string;
      processingTimeMs?: number;
      proposal: DynamicQuestionProposal;
    }
  >;
  uppercase?: never;
  lowercase?: never;
  pronunciation?: never;
  samples?: unknown;
}

export interface AlphabetSample {
  text: string;
  aliases?: Array<{
    text: string;
    classifier?: string;
    spelling?: string;
    pronunciation?: string;
    meaning?: string;
  }>;
  classifier?: string;
  spelling?: string;
  pronunciation?: string;
  meaning?: string;
  image?: string;
  minimumAge: number;
}

export interface AlphabetDictionary {
  schemaVersion: 1;
  words: AlphabetSample[];
}

export interface KidLearningDictionaryEntry {
  id: string;
  reviewed?: boolean; image?: string;
  audio?: string;
  minimumAge: number;
  translations: Partial<Record<"en" | "vi", Omit<AlphabetSample, "image" | "minimumAge">>>;
}

export interface KidLearningDictionary {
  schemaVersion: 2;
  entries: KidLearningDictionaryEntry[];
}

export interface ContentV2TopicAssetSummary {
  filename: string;
  size: number;
  mimeType: string;
}

export interface AlphabetQuestionContent {
  letter: string;
  uppercase: string;
  lowercase: string;
  pronunciation?: string;
  resources: AlphabetLetterResource[];
}

export interface AlphabetLetterResource {
  id: string;
  title: string;
  url: string;
  description?: string;
  durationSeconds?: number;
}

export interface AlphabetQuestionRecord
  extends QuestionRecordBase, AlphabetQuestionContent {
  type: "alphabet";
  category?: never;
  text_en?: never;
  text_vn?: never;
  answer?: never;
  image_datas?: never;
  explanation?: never;
  authoringMode?: never;
  advancedDynamic?: never;
  aiResponse?: never;
  aiFixHistory?: never;
  samples?: never;
}

export interface PronunciationCell {
  text: string;
  speech?: string;
  audio?: string;
}

export interface PronunciationSoundQuestionRecord extends QuestionRecordBase {
  type: "pronunciation-sound";
  title?: string;
  letter: PronunciationCell;
  tones: PronunciationCell[];
  sounds: Array<{ sound: PronunciationCell; forms: PronunciationCell[] }>;
  category?: never;
  text_en?: never;
  text_vn?: never;
  answer?: never;
  image_datas?: never;
  explanation?: never;
  authoringMode?: never;
  reference?: never;
  advancedDynamic?: never;
  aiResponse?: never;
  aiFixHistory?: never;
  samples?: never;
}

export type QuizQuestionRecord =
  ContestQuizQuestionRecord | AlphabetQuestionRecord | PronunciationSoundQuestionRecord;

export type QuestionIssue = "missing-image" | "wrong-question" | "wrong-answer";
export interface QuestionFeedback {
  issues: QuestionIssue[];
  note?: string;
  updatedAt: string;
}

export type SyncedQuestionFeedbackStatus = "pending" | "fixed" | "ignored";

export interface SyncedQuestionFeedback {
  schemaVersion: 1;
  id: string;
  source: {
    projectId: string;
    topicId: string;
    quizId: string;
    questionId: string;
    issueTypes: string[];
    comment: string | null;
    params: Record<string, unknown> | null;
    reportedAt: string;
    reportedBy: string;
  };
  review: {
    status: SyncedQuestionFeedbackStatus;
    note: string | null;
    updatedAt: string | null;
  };
}

export interface QuestionFeedbackOverview {
  key: string;
  topicId: string;
  topicTitle: string;
  quizId: string;
  quizTitle: string;
  questionId: string;
  questionText: string;
  reports: SyncedQuestionFeedback[];
}

export interface QuestionFeedbackSyncResult {
  projectId: string;
  fetched: number;
  saved: number;
  skipped: number;
  cursor: { reportedAt: string; documentName: string } | null;
}

export const supportedQuizBuilderApiVersions = [1] as const;
export const currentQuizBuilderApiVersion =
  supportedQuizBuilderApiVersions.at(-1)!;

export type SpeechLanguage = "en" | "vi";
export interface SpeechLanguageSettings {
  voiceURI: string;
  letterRate: number;
  wordRate: number;
  meaningRate: number;
  pauseMs: number;
}

export interface AppSettings {
  repositoryPath: string | null;
  environment: "development" | "staging" | "production";
  localWebProtocol: LocalWebProtocol;
  aiProfile: "thorough" | "fast";
  locale: "en" | "vi";
  appearance: "system" | "light" | "dark";
  speech: Record<SpeechLanguage, SpeechLanguageSettings>;
}

export interface AuthUser {
  uid: string;
  email: string;
  displayName: string | null;
  emailVerified: boolean;
}

export interface AuthState {
  user: AuthUser | null;
}

export interface EnvironmentReadinessCheck {
  id: "configuration" | "authentication";
  ready: boolean;
  message: string;
}

export interface EnvironmentReadiness {
  environment: AppSettings["environment"];
  projectId: string | null;
  ready: boolean;
  checks: EnvironmentReadinessCheck[];
}
export interface PublishableQuiz {
  contestId: string;
  quizId: string;
  title: string;
  icon?: string;
  grade: string | null;
  round: string | null;
  year: string | null;
  supportedLanguages: QuizSupportedLanguage[];
  supportsMultilingual: boolean;
  questionCount: number;
  contentHash: string;
  quizBuilderApiVersion: number;
}

export interface PublishResult {
  contestId: string;
  quizId: string;
  contentHash: string;
  questionCount: number;
  publishedAt: string;
}

export interface ContentV2PublishResult {
  kind: "topic" | "quiz";
  topicId: string;
  quizId?: string;
  contentHash: string;
  publishedAt: string;
}

export interface ContentV2QuizPublishPreview {
  firestore: {
    marketplaceQuizDocument: {
      operation: "upsert";
      path: string;
      data: Record<string, unknown>;
    };
    quizDocument: {
      operation: "upsert";
      path: string;
      data: Record<string, unknown>;
    };
    questionDocuments: Array<{
      operation: "upsert";
      path: string;
      data: Record<string, unknown>;
    }>;
    resourceDocuments: Array<{
      operation: "upsert";
      path: string;
      data: Record<string, unknown>;
    }>;
    cleanup: string[];
  };
  firebaseStorage: {
    uploads: Array<{
      operation: "upload";
      reference: string;
      localSourcePath: string;
      destinationPath: string;
      contentHash: string;
      mimeType: string;
    }>;
  };
}
export interface ContentV2TopicPublishPreview {
  firestore: {
    topicDocument: {
      operation: "upsert";
      path: string;
      data: Record<string, unknown>;
    };
  };
  firebaseStorage: { uploads: [] };
}

export type AiMigrationJobStatus =
  "queued" | "running" | "paused" | "completed" | "cancelled" | "failed";
export interface AiMigrationJob {
  id: string;
  scope?: "quiz" | "topic" | "all-topics" | "verify-answers" | "convert-dynamic" | "detect-contexts" | "convert-latex" | "translate-choices" | "fix-symbols" | "check-answers";
  contestId: string;
  quizId: string;
  quizTitle: string;
  manifestPath: string;
  context: Record<string, unknown>;
  status: AiMigrationJobStatus;
  total: number;
  processed: number;
  succeeded: number;
  failed: number;
  skippedImages: number;
  skippedVerified: number;
  currentQuestion?: string;
  errors: Array<{ questionNo: string; message: string }>;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  /** Set while the job waits for an AI usage limit to reset; it resumes on its own at this time. */
  autoResumeAt?: string;
  /** The usage-limit error that paused the job. */
  autoResumeReason?: string;
}

export type QuizAiMigrationJob = Omit<
  AiMigrationJob,
  "manifestPath" | "context"
>;

export interface AiMigrationJobsSnapshot {
  concurrency: number;
  jobs: AiMigrationJob[];
}

export type DynamicQuestionAiJobOperation = "generate" | "regenerate" | "fix" | "answer" | "revise-static" | "pdf-create" | "pdf-reimport" | "pdf-reextract-images" | "content-v3-migration" | "archive-v3-import";
/** A usable AI result that a check of Tools kept out. Nothing uses it until a person applies it. */
export interface RejectedAiProposal {
  /** Why the check refused it, in the administrator's language where known. */
  reasons: string[];
  result: StaticQuestionAnswerResult;
}
export interface StaticQuestionAnswerResult {
  /** The whole proposal, when a check refused part of it. A job moves it to `job.rejected`. */
  rejected?: RejectedAiProposal;
  /** Answer verification only: correct and needs_review results leave the stored answer and explanations unchanged. */
  verdict?: "correct" | "fixed" | "needs_review";
  answerOnly?: true;
  aiResponse?: string;
  availableImages?: string[];
  /** Formatting-only draft for question wording. An empty object means there was no table to add. */
  tableRevision?: { en?: string; vi?: string };
  latexRevision?: Array<{ id: string; text: string }>;
  /** Set when a LaTeX conversion replaced an image, so Static needs a new review. `body` is the body image list without it. */
  latexImages?: { body?: string[] };
  /** What a LaTeX conversion refused or replaced, also part of aiResponse. */
  latexNotes?: string[];
  imageRevision?: { body?: string[]; choices: Record<string, string>; imageOnly: boolean; inlineText?: { en?: string; vi?: string } };
  revision?: { textEn: string; textVi: string; unit: string; bodyImages?: string[] | null; choices: Array<{ key: string; value: string }>; choicesVi?: Array<{ key: string; value: string }> };
  /** The picture that becomes the answer of a question answered with a drawing. Its answer type becomes image. */
  answerImage?: string;
  /** The options in `revision.choices` are new: the person asked to turn a question without choices into multiple choice. */
  newChoices?: boolean;
  correctChoice: string;
  correctValue: string;
  /** Answer checks only: what could make the answer different. Left out when the AI has no doubt. */
  doubt?: string;
  explanation: {
    en: string;
    vi: string;
  };
  model: string;
}
export interface DynamicQuestionAiJobInput {
  operation: DynamicQuestionAiJobOperation;
  question: QuizQuestionRecord;
  migrationTaskId?: string;
  currentSummary?: GetGoDynamicQuestionSummary;
  context: Record<string, unknown>;
  diagnostics?: string[];
  regenerateStatic?: boolean;
  fixImages?: boolean;
  solveQuestion?: boolean;
  updateText?: boolean;
  instructions: string;
  route: string;
  manifestPath?: string;
}
export interface DynamicQuestionAiJob {
  previewConflicts?: string[];
  /** Set when a check refused a static result, or part of it. */
  rejected?: RejectedAiProposal;
  /** Static edits of a Dynamic conversation that a check left out. */
  rejectedStaticChanges?: DynamicQuestionFixResult["rejectedStaticChanges"];
  id: string;
  operation: DynamicQuestionAiJobOperation;
  input: DynamicQuestionAiJobInput;
  status: AiMigrationJobStatus;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  error?: string;
  resultRoute?: string;
  steps?: DeploymentJobReportStep[];
  logs?: BackgroundJobLog[];
  result?: DynamicQuestionProposalResult | DynamicQuestionFixResult | StaticQuestionAnswerResult;
  draftStatus?: "pending" | "saved" | "discarded" | "superseded";
  /** Set when an image extraction command put its new images into the saved question by itself. */
  autoSaved?: true;
  /** Why the result of an image extraction command stayed a draft instead of being saved. */
  draftReason?: "question-edited" | "unplaced-images" | "option-text" | "images-removed" | "save-failed";
  /** Set while the job waits for an AI usage limit to reset; it resumes on its own at this time. */
  autoResumeAt?: string;
}
export interface DynamicQuestionAiJobsSnapshot { jobs: DynamicQuestionAiJob[]; }

export type BackgroundJobKind = "ai-question" | "ai-migrate" | "publish" | "deploy" | "amc-import" | "source-pdf-sync" | "web-git" | "contest-schedule"; export type DeploymentProduct = "web" | "app"; export type LocalRuntimeId = DeploymentProduct | "web-production" | "design"; export type WebDeploymentTarget = "development" | "staging" | "production"; export type DeploymentComponent = "firebase" | "web" | "mobile-ios" | "mobile-android" | "release"; export type DeploymentOperation = "run" | "run-device" | "build" | "deploy"; export type ReleaseScope = "all" | "web" | "ios" | "android";
export type ReleaseStageOutcome = "deployed" | "up-to-date" | "warning";
export type ReleaseDoctorCheckStatus = "checking" | "ready" | "warning" | "action-required"; export interface ReleaseDoctorCheck { id: "web" | "ios" | "android"; status: ReleaseDoctorCheckStatus; title: string; summary: string; details: string[]; }
export interface ReleaseDoctorSnapshot { target: Exclude<WebDeploymentTarget, "development">; checkedAt: string; ready: boolean; checks: ReleaseDoctorCheck[]; webUrl?: string; lastDeployedAt?: Partial<Record<"web" | "ios" | "android", string>>; } export interface WebReleaseSummary { releaseId: string; createdAt: string; gitCommit: string; note?: string; stagingStatus: string; productionStatus: string; artifactBytes: number; stagingUrl: string; productionUrl: string; stagingDeployedAt?: string; productionDeployedAt?: string; activeStaging: boolean; activeProduction: boolean; }
export interface WebReleaseReadinessCheck { id: "artifact" | "environment" | "staging"; status: Exclude<ReleaseDoctorCheckStatus, "checking">; title: string; summary: string; details: string[]; }
export interface WebReleaseReadiness { target: Exclude<WebDeploymentTarget, "development">; releaseId: string; checkedAt: string; ready: boolean; checks: WebReleaseReadinessCheck[]; }
export interface WebBuildRepositoryStatus { id: "web" | "tools" | "logics"; changes: string[]; }
export interface WebBuildReadiness { checkedAt: string; ready: boolean; repositories: WebBuildRepositoryStatus[]; }
export interface DeploymentItemState {
  id: "firestore-rules" | "firestore-indexes" | "storage-rules" | "storage-cors" | "firebase-inputs" | `functions:${string}` | "web" | "web-inputs" | "web-config";
  localHash: string | null;
  deployedHash: string | null;
  changed: boolean;
}
export interface DeploymentComponentState {
  component: DeploymentComponent;
  status: "build-required" | "not-deployed" | "changed" | "up-to-date";
  builtAt?: string;
  buildVersion?: string;
  deployedAt?: string;
  deployedVersion?: string;
  items: DeploymentItemState[];
}
export interface IosSigningState {
  style: "automatic" | "manual" | "invalid";
  configured: boolean;
  provisioningProfile?: string;
  certificate?: string;
}
export interface NativeVersionState {
  version: string;
  next: { patch: string; minor: string; major: string };
}
export interface DeploymentStateSnapshot {
  target: WebDeploymentTarget;
  firebaseProject: string;
  functionsRegion: string;
  firebaseConsoleUrl: string;
  webUrl: string;
  rules: DeploymentComponentState;
  web: DeploymentComponentState;
  iosSigning?: IosSigningState;
  nativeVersion?: NativeVersionState;
}
export interface LocalWebRuntimeSnapshot {
  status: "offline" | "starting" | "online" | "error";
  url: string;
  networkUrl?: string;
  managed: boolean;
  target?: WebDeploymentTarget;
  pid?: number;
  startedAt?: string;
  error?: string;
  lastJob?: BackgroundJob;
  protocol?: LocalWebProtocol;
}
export type LocalWebProtocol = "http" | "https";
export interface DeploymentJobReportStep {
  /** A page that shows what this task made (a quiz, a question). The job page links done tasks to it. */
  resultRoute?: string;
  /** A file in the quiz repository, relative to it, that this task made or used (e.g. a downloaded PDF). The job page opens it. */
  resultFile?: string;
  topicTitle?: import("./localized-text.js").LocalizedText;
  id: string;
  label: string;
  status: "pending" | "running" | "completed" | "failed" | "cancelled" | "skipped";
  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;
  completed?: number;
  total?: number;
  details: string[];
  /** Results of this task that a check refused, each with the page where a person can compare and apply it. The job page lists them. */
  refused?: Array<{ label: string; reason: string; route: string }>;
}
export interface DeploymentJobReport {
  operation: DeploymentOperation;
  component: DeploymentComponent | BackgroundJobKind;
  target?: WebDeploymentTarget;
  startedAt: string;
  finishedAt?: string;
  durationMs?: number;
  version?: string;
  items: DeploymentItemState[];
  steps: DeploymentJobReportStep[];
}
export interface BackgroundJobLog {
  timestamp: string;
  stream: "system" | "stdout" | "stderr";
  message: string;
}
export interface BackgroundJob {
  id: string;
  kind: BackgroundJobKind;
  name: string;
  description: string;
  status: AiMigrationJobStatus;
  completed: number;
  total: number;
  progressLabel?: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;
  route?: string; deploymentProduct?: DeploymentProduct;
  component?: DeploymentComponent;
  operation?: DeploymentOperation;
  target?: WebDeploymentTarget; releaseScope?: ReleaseScope; releaseId?: string; releaseNote?: string; releaseStageFinishedAt?: Partial<Record<"web" | "ios" | "android", string>>; releaseStageOutcomes?: Partial<Record<"web" | "ios" | "android", ReleaseStageOutcome>>;
  version?: string;
  buildNumber?: string;
  cancellable: boolean;
  pausable?: boolean;
  aiOperation?: DynamicQuestionAiJobOperation;
  aiImageFix?: "only" | "and-solve";
  aiQuestionNumber?: string;
  aiQuizTitle?: string;
  /** Why a check refused a usable AI result, which can still be applied on the question's page. */
  aiRejected?: string[];
  retryable?: boolean;
  error?: string;
  /** When a job paused by an AI usage limit resumes on its own. */
  autoResumeAt?: string;
  logs?: BackgroundJobLog[];
  report?: DeploymentJobReport;
}
export interface NativeRunRecord {
  jobId: string;
  finishedAt: string;
  version?: string;
  buildNumber?: string;
  error?: string;
}
/** Last success and last failure of one native task; outlives the jobs themselves. */
export interface NativeRunHistory {
  operation: DeploymentOperation;
  component: DeploymentComponent;
  target: WebDeploymentTarget;
  lastSuccess?: NativeRunRecord;
  lastFailure?: NativeRunRecord;
}
export interface BackgroundJobsSnapshot {
  aiConcurrency: number;
  jobs: BackgroundJob[];
  nativeRuns?: NativeRunHistory[];
}
export interface MarketplaceSyncJobItem {
  kind: "topic" | "quiz";
  topicId: string;
  quizId?: string;
}
export type ConfigDeployItemId = "paymentPackages" | "paymentEvents";
export interface ConfigDeployEntry { hash: string; count: number; deployedAt: string; deployedFrom: string }
export interface ConfigDeployStateSnapshot {
  environment: AppSettings["environment"];
  items: Array<{ id: ConfigDeployItemId; count: number; localHash: string; deployed: ConfigDeployEntry | null }>;
}

export interface PaymentPackage {
  id: string; platform: "web" | "ios" | "android"; storeProductId?: string; storeBasePlanId?: string; serviceCode?: string; name: { en: string; vi: string }; type: "free" | "monthly" | "annual" | "one-time";
  targetEnvironments: Array<AppSettings["environment"]>;
  info: { en: string; vi: string }; benefits: { en: string[]; vi: string[] }; price: { amount: number; currency: string };
}
export interface VietQrConfigurationInput {
  apiBaseUrl: string;
  apiUsername: string;
  apiPassword: string;
  bankCode: string;
  bankAccount: string;
  userBankName: string;
  callbackUsername: string;
  callbackPassword: string;
  callbackSigningKey: string;
}
export interface VietQrRuntimeStatus {
  enabled: boolean;
  configuredAt: string | null;
  configuredBy: string | null;
  environment: "sandbox" | "production" | null;
  bankAccountLast4: string | null;
}
interface PaymentEventBase {
  id: string; name: { en: string; vi: string }; info: { en: string; vi: string };
  recurrence: "one-time" | "yearly"; startsOn: string; endsOn: string; enabled: boolean;
  targetEnvironments: Array<AppSettings["environment"]>;
}
export type PaymentEvent = PaymentEventBase & (
  | { type: "sale"; discountPercent: number; serviceCodeSuffix: string; targets: { packageIds: string[]; topicIds: string[] } }
  | { type: "premium-preview"; premiumDays: number; targets: { userTypes: Array<"new-registration" | "legacy-migration">; platforms: Array<"web" | "ios" | "android"> } }
);
export type BillingOrderStatus = "creating" | "pending" | "paid" | "failed" | "cancelled" | "expired" | "needs-review" | "unknown";
export type BillingPurchaseType = "subscription" | "topic" | "unknown";
export interface BillingOrderListItem {
  id: string;
  transactionId: string;
  parentUid: string;
  purchaseType: BillingPurchaseType;
  productId: string;
  productName: string;
  topicId: string | null;
  provider: string;
  amount: number;
  currency: string;
  status: BillingOrderStatus;
  environment: string;
  createdAt: string | null;
  updatedAt: string | null;
  checkoutExpiresAt: string | null;
  duplicatePaymentCount: number;
}
export interface BillingOrderQuery {
  search?: string;
  status?: BillingOrderStatus;
  purchaseType?: Exclude<BillingPurchaseType, "unknown">;
  environment?: string;
  cursor?: string;
  limit?: number;
}
export interface BillingOrderPage { items: BillingOrderListItem[]; nextCursor: string | null }
export interface PaymentReviewItem {
  id: string; paymentId: string; parentUid: string; parentName: string; parentEmail: string;
  transactionId: string; orderId: string; providerTransactionId: string; productId: string;
  productName?: { en?: string; vi?: string }; amount: number; currency: string;
  transferredAt: string | null; reason: string; status: "pending" | "resolved";
  note: string; feedback: string; requestedAt: string | null; updatedAt: string | null;
  resolvedAt: string | null; resolvedBy: string | null;
}
export interface PaymentReviewPage { items: PaymentReviewItem[]; nextCursor: string | null }
export interface BillingOrderUser {
  id: string;
  name: string;
  email: string;
  packageId: string;
  subscriptionExpiresAt: string | null;
}
export interface BillingOrderProduct {
  id: string;
  name: string;
  type: string;
  amount: number | null;
  currency: string;
}
export interface BillingOrderTransaction {
  id: string;
  status: BillingOrderStatus;
  providerTransactionId: string;
  referenceNumber: string;
  providerTransactionTime: string | null;
  paidAt: string | null;
  failedAt: string | null;
  cancelledAt: string | null;
  expiredAt: string | null;
  updatedAt: string | null;
}
export interface BillingOrderAccess {
  kind: "subscription" | "topic";
  id: string;
  status: string;
  startsAt: string | null;
  expiresAt: string | null;
  grantedAt: string | null;
}
export interface BillingOrderEvent {
  id: string;
  event: string;
  createdAt: string | null;
  success: boolean | null;
  direction: string;
  endpoint: string;
  httpStatus: number | null;
  durationMs: number | null;
  detail: Record<string, unknown>;
}
export interface BillingDuplicatePayment {
  id: string;
  status: string;
  providerTransactionId: string;
  amount: number;
  referenceNumber: string;
  providerTransactionTime: string | null;
  createdAt: string | null;
}
export type BillingOrderWarningCode = "missing-transaction" | "status-mismatch" | "missing-user" | "missing-product" | "missing-access" | "missing-pending" | "stale-pending" | "duplicate-count-mismatch";
export interface BillingOrderDetail {
  order: BillingOrderListItem;
  transaction: BillingOrderTransaction | null;
  user: BillingOrderUser | null;
  product: BillingOrderProduct | null;
  access: BillingOrderAccess | null;
  pending: boolean;
  duplicatePayments: BillingDuplicatePayment[];
  events: BillingOrderEvent[];
  warnings: BillingOrderWarningCode[];
}
export type GetGoMembershipTier = "free" | "premium" | "admin";
export interface GetGoMemberAccount {
  id: string;
  name: string;
  email: string;
  membership: GetGoMembershipTier;
  accountStatus: "active" | "orphaned";
  subscriptionStartsAt: string | null;
  subscriptionExpiresAt: string | null;
}
export interface GetGoMemberQuery {
  membership?: GetGoMembershipTier;
  search?: string;
  cursor?: string;
  limit?: number;
}
export interface GetGoMemberPage { items: GetGoMemberAccount[]; nextCursor: string | null }
export interface ImagePdfInput {
  path: string;
  directory: string;
  name: string;
  size: number;
  mimeType: string;
  data: ArrayBuffer;
}

export interface ImagePdfSelection {
  images: ImagePdfInput[];
  defaultDirectory: string | null;
}

export interface ImagePdfOrientation {
  path: string;
  rotation: number;
  rawRotation?: 0 | 90 | 180 | 270;
  sourceOrientation?: 0 | 90 | 180 | 270;
  deskewRotation?: number;
  confidence?: number;
  detected: boolean;
}

export type DynamicQuestionProposal = GetGoDynamicQuestionProposal;
export type DynamicQuestionProposalResult = GetGoDynamicQuestionProposalResult;
export interface DynamicStaticQuestionChange {
  path: string;
  operation: "set" | "remove";
  value?: unknown;
  reason: string;
}
export type DynamicQuestionFixResult = GetGoDynamicQuestionFixResult & {
  staticQuestionChanges?: DynamicStaticQuestionChange[];
  /** Static edits that a check left out. A job moves them to `job.rejectedStaticChanges`. */
  rejectedStaticChanges?: { reasons: string[]; changes: DynamicStaticQuestionChange[] };
};

export interface SafeWordDictionary {
  schemaVersion: 2;
  words: { en: string[]; vi: string[] };
  allowedPhrases: { en: string[]; vi: string[] };
}

export interface ContentSafetyWarning {
  label: string;
  findings: Array<{ language: "en" | "vi"; term: string; path: string; excerpt: string }>;
}

export type ContentSafetyFinding = ContentSafetyWarning["findings"][number];

export interface SafeWordSyncStatus {
  status: "up-to-date" | "needs-sync";
  sourcePath: string;
  sharedPath: string;
}
export interface FirebaseCliProjectAccess {
  environment: "development" | "staging" | "production";
  projectId: string | null;
  accessible: boolean;
}

export interface FirebaseCliAccessSnapshot {
  installed: boolean;
  authenticated: boolean;
  accountEmail: string | null;
  error: string | null;
  projects: FirebaseCliProjectAccess[];
}

export interface DesktopApi extends StartupEnvironmentDesktopApi, AvatarSetDesktopApi, ContentV3DeployDesktopApi, V2FormatDeployDesktopApi, MarketPreviewDesktopApi, ScreenshotManagerDesktopApi, DesignProjectsDesktopApi, AmcImportDesktopApi, PdfSourceBundleDesktopApi, QuizExamSplitDesktopApi, WebGitDesktopApi {
  listContentV3FolderChildren(relativePath: string): Promise<Array<{ path: string; label: string; hasChildren: boolean; acceptsQuizzes: boolean }>>;
  /** Which levels, years and regions a content-v3 contest folder has quizzes for. */
  loadContestCoverage(relativePath: string): Promise<ContestCoverage>;
  /** Every contest folder (IKMC, SEAMO, …) with its coverage and source catalog. */
  loadAllContestCoverage(): Promise<Array<{ folder: string; coverage: ContestCoverage; started: boolean }>>;
  /** The contests' round dates in Vietnam, with what the daily checks found. */
  readContestSchedule(): Promise<import("../../features/topics/domain/contest-schedule-updates.js").ContestScheduleSnapshot>;
  /** Starts a check of the round dates (or finds the one running); returns its job id. */
  checkContestSchedule(): Promise<string>;
  /** Saves the folder's coverage settings in its manifest and returns the coverage they give. */
  saveContestCoverageConfig(relativePath: string, config: ContestCoverageConfig): Promise<ContestCoverage>;
  /** Marks a quiz or source file of a contest as a copy of `keep`, or (keep null) no longer; returns the contest's marks. */
  /** Every contest's duplicate marks and checked pairs, by contest name in capitals. */
  readContestDuplicates(): Promise<Record<string, import("../../features/topics/domain/contest-coverage.js").ContestMarks>>;
  saveContestDuplicate(contest: string, item: string, keep: string | null): Promise<import("../../features/topics/domain/contest-coverage.js").ContestMarks>;
  /** Marks two quizzes or copies of a contest as different papers (both kept), or no longer; returns the contest's marks. */
  /** Sets a Content V3 quiz's country or region (null clears it), as its quiz page shows it. */
  saveContestQuizRegion(manifestPath: string, region: string | null): Promise<void>;
  saveContestDistinct(contest: string, a: string, b: string, distinct: boolean): Promise<import("../../features/topics/domain/contest-coverage.js").ContestMarks>;
  /** Puts a source PDF into the contest archive for a missing slot; returns its path relative to sources/, ready to convert. */
  placeContestSourceFile(relativePath: string, sourcePath: string, slot: { level: string; year: number; round: string }, pages?: [number, number]): Promise<string>;
  /** Reads the contest's source PDFs whose name leaves the year, level or exams unknown; cached, so each is read once. */
  createContentV3Folder(parentPath: string, name: string): Promise<{ path: string; label: string; hasChildren: boolean; acceptsQuizzes: boolean }>;
  createContentV3Topic(parentPath: string, topic: ContentV2Topic): Promise<void>;
  saveContentV3FolderInfo(relativePath: string, info: { name: { en: string; vi: string }; description: { en: string; vi: string }; subjects: string[]; grades: number[]; folder?: ContentV3FolderMetadataInput }): Promise<void>;
  /** The folder information editor's extra fields (kind, logo as a data URI, rules, website). */
  getContentV3FolderMetadata(relativePath: string): Promise<ContentV3FolderMetadataInput>;
  moveContentV3Topic(topicPath: string, destinationPath: string): Promise<string>;
  trashContentV3Topic(topicPath: string): Promise<void>;
  moveContentV3Quiz(topicPath: string, quizId: string, destinationPath: string): Promise<string>;
  previewContentV3FolderMigration(): Promise<ContentV3FolderMigrationPlan>;
  migrateContentV3FolderStructure(): Promise<ContentV3FolderMigrationResult>;
  restartApp(): Promise<void>;
  getAppearance(): Promise<{ source: "system" | "light" | "dark"; dark: boolean }>;
  setAppearance(source: "system" | "light" | "dark"): Promise<{ source: "system" | "light" | "dark"; dark: boolean }>;
  onOpenRoute(listener: (route: string) => void): () => void;
  browseImagePdfInputs(mode: "files" | "folder"): Promise<ImagePdfSelection | null>;
  loadImagePdfInputs(paths: string[]): Promise<ImagePdfSelection>;
  detectImagePdfOrientations(paths: string[]): Promise<ImagePdfOrientation[]>;
  resolveDroppedFilePath(file: File): string;
  saveGeneratedPdf(data: ArrayBuffer, suggestedName: string, defaultDirectory?: string | null): Promise<{ filePath: string } | null>;
  getSettings(): Promise<AppSettings>;
  chooseRepository(): Promise<string | null>;
  loadLegacyOverview(path?: string): Promise<RepositoryViewData>;
  publishMarketplaceTopic(topicId: string, state: import("../../features/topics/domain/content-v2.js").MarketplaceTopicState): Promise<MarketplaceTopicPublishResult>; syncContentV2Marketplace(items: MarketplaceSyncJobItem[]): Promise<BackgroundJobsSnapshot>;
  listPaymentPackages(): Promise<PaymentPackage[]>;
  savePaymentPackages(items: PaymentPackage[]): Promise<PaymentPackage[]>;
  /** To `target` (an environment page), else the environment Tools is set to. */
  syncPaymentPackages(target?: AppSettings["environment"]): Promise<{ count: number; syncedAt: string; stateNote?: string }>;
  getVietQrRuntimeStatus(target?: AppSettings["environment"]): Promise<VietQrRuntimeStatus>;
  configureVietQrRuntime(input: VietQrConfigurationInput, target?: AppSettings["environment"]): Promise<VietQrRuntimeStatus>;
  disableVietQrRuntime(target?: AppSettings["environment"]): Promise<VietQrRuntimeStatus>;
  loadGetGoAccessPolicy(target?: AppSettings["environment"]): Promise<GetGoAccessPolicy>;
  saveGetGoAccessPolicy(policy: GetGoAccessPolicy, target?: AppSettings["environment"]): Promise<GetGoAccessPolicy>;
  listPaymentEvents(): Promise<PaymentEvent[]>;
  savePaymentEvents(items: PaymentEvent[]): Promise<PaymentEvent[]>;
  /** To `target` (an environment page), else the environment Tools is set to. */
  syncPaymentEvents(target?: AppSettings["environment"]): Promise<{ count: number; syncedAt: string; nativeOffers: { apple: number; google: number; skipped: string[] }; stateNote?: string }>;
  /** Payment packages and sale events for the signed-in environment against what it last received (deploy state in git). */
  getConfigDeployState(target?: AppSettings["environment"]): Promise<ConfigDeployStateSnapshot>;
  listBillingOrders(query: BillingOrderQuery, target?: AppSettings["environment"]): Promise<BillingOrderPage>;
  loadBillingOrderDetail(orderId: string, target?: AppSettings["environment"]): Promise<BillingOrderDetail>;
  listPaymentReviews(cursor?: string, limit?: number, target?: AppSettings["environment"]): Promise<PaymentReviewPage>;
  resolvePaymentReview(reviewId: string, feedback: string, target?: AppSettings["environment"]): Promise<PaymentReviewItem>;
  listGetGoMembers(query: GetGoMemberQuery): Promise<GetGoMemberPage>;
  setGetGoMembership(memberId: string, membership: GetGoMembershipTier, startsAt?: string | null, expiresAt?: string | null): Promise<void>;
  deleteGetGoMember(memberId: string): Promise<{ deleted: true; authenticationDeleted: boolean }>;
  suggestGetGoUpgradeTestEmail(): Promise<{ email: string; projectId: string }>;
  createGetGoUpgradeTestAccount(email: string, password: string, scenario: "matched-topics" | "manual-topics"): Promise<{ uid: string; email: string; scenario: "matched-topics" | "manual-topics"; projectId: string }>;
  loadSafeWordDictionary(): Promise<SafeWordDictionary>;
  saveSafeWordDictionary(dictionary: SafeWordDictionary): Promise<SafeWordDictionary>;
  getSafeWordSyncStatus(): Promise<SafeWordSyncStatus>;
  syncSafeWordDictionary(): Promise<SafeWordSyncStatus>;
  inspectContentSafety(value: unknown): Promise<ContentSafetyFinding[]>;
  onContentSafetyWarning(listener: (warning: ContentSafetyWarning) => void): () => void;
  loadContentV2Topic(topicId: string, dataset?: "v2" | "v3"): Promise<ContentV2Topic>;
  /** With `quizId`, reads only that quiz of the topic (a quiz or question page). */
  /** `groupPath`: the group of quizzes the route may name; loaded instead of the topic when it is one. */
  loadContentV2Route(topicId?: string, dataset?: "v2" | "v3", quizId?: string, groupPath?: string): Promise<ContentV2RouteData>;
  loadContentV2SyncPreview(): Promise<ContentV2RouteData>;
  loadContentV2Quiz(topicId: string, quizId: string, dataset?: "v2" | "v3"): Promise<ContentV2Quiz>;
  loadContentV2Question(
    topicId: string,
    quizId: string,
    questionId: string,
    dataset?: "v2" | "v3",
  ): Promise<ContentV2Question>;
  syncQuestionFeedback(): Promise<QuestionFeedbackSyncResult>;
  listAllQuestionFeedback(): Promise<SyncedQuestionFeedback[]>;
  listQuestionFeedbackOverview(): Promise<QuestionFeedbackOverview[]>;
  loadQuestionFeedback(topicId: string, quizId: string, questionId: string): Promise<SyncedQuestionFeedback[]>;
  updateQuestionFeedbackReview(topicId: string, quizId: string, feedbackId: string, status: SyncedQuestionFeedbackStatus, note?: string): Promise<SyncedQuestionFeedback>;
  loadContentV2QuizResources(
    topicId: string,
    quizId: string,
  ): Promise<Record<string, unknown>>;
  saveContentV2QuizDictionary(
    topicId: string,
    quizId: string,
    dictionary: AlphabetDictionary,
  ): Promise<AlphabetDictionary>;
  loadContentV2TopicDictionary(topicId: string): Promise<KidLearningDictionary>;
  saveContentV2TopicDictionary(
    topicId: string,
    dictionary: KidLearningDictionary,
  ): Promise<KidLearningDictionary>;
  listContentV2TopicAssets(topicId: string): Promise<ContentV2TopicAssetSummary[]>;
  readContentV2TopicAsset(topicId: string, filename: string): Promise<string>;
  importContentV2TopicAssets(topicId: string): Promise<ContentV2TopicAssetSummary[]>;
  trashContentV2TopicAsset(topicId: string, filename: string): Promise<ContentV2TopicAssetSummary[]>;
  showContentV2TopicAssetsFolder(topicId: string): Promise<void>; saveContentV2Topic(topic: ContentV2Topic, dataset?: "v2" | "v3"): Promise<ContentV2Topic>;
  setContentV2MarketplaceState(target: "topics" | "quizzes", ids: string[], state: import("../../features/topics/domain/content-v2.js").MarketplaceTopicState, topicId?: string): Promise<MarketplaceStateUpdateResult>;
  applyContentV2MarketplaceAccess(): Promise<MarketplaceAccessManagementResult>;
  saveContentV2Quiz(
    topicId: string,
    quiz: ContentV2Quiz,
    dataset?: "v2" | "v3",
  ): Promise<ContentV2Quiz>;
  saveContentV2Question(
    topicId: string,
    quizId: string,
    question: ContentV2Question,
    dataset?: "v2" | "v3",
  ): Promise<ContentV2Question>;
  /** Adds an empty context question just before the given question; returns it. */
  createContentV2ContextQuestion(topicId: string, quizId: string, beforeQuestionId: string, dataset?: "v2" | "v3"): Promise<ContentV2Question>;
  saveContentV3QuizNormalization(
    topicId: string,
    quizId: string,
    changes: import("../../features/topics/domain/content-v3-normalization.js").QuizNormalizationChange[],
  ): Promise<import("../../features/topics/domain/content-v3-normalization.js").QuizNormalizationSaveResult>;
  deleteContentV2Topic(topicId: string): Promise<{ id: string }>;
  deleteContentV2Quiz(
    topicId: string,
    quizId: string,
    dataset?: "v2" | "v3",
  ): Promise<{ topicId: string; id: string }>;
  deleteContentV2Question(
    topicId: string,
    quizId: string,
    questionId: string,
  ): Promise<{ topicId: string; quizId: string; id: string }>;
  setEnvironment(environment: AppSettings["environment"]): Promise<AppSettings>;
  setAiProfile(profile: AppSettings["aiProfile"]): Promise<AppSettings>;
  setLocale(locale: AppSettings["locale"]): Promise<AppSettings>;
  setSpeechSettings(
    language: SpeechLanguage,
    settings: SpeechLanguageSettings,
  ): Promise<AppSettings>;
  checkEnvironmentReadiness(): Promise<EnvironmentReadiness>;
  getFirebaseCliAccess(): Promise<FirebaseCliAccessSnapshot>;
  openFirebaseCliLogin(reauthenticate?: boolean): Promise<void>;
  publishQuiz(contestId: string, quizId: string): Promise<PublishResult>;
  publishContentV2Topic(topicId: string): Promise<ContentV2PublishResult>;
  syncMarketplaceTopicReviews(topicId: string): Promise<{ topicId: string; reviewCount: number }>;
  syncListedMarketplaceTopicReviews(): Promise<BackgroundJobsSnapshot>;
  listMarketplaceTopicReviews(input: { topicId: string; pageSize: number; cursor?: string }): Promise<import("../../features/topics/domain/marketplace-reviews.js").MarketplaceTopicReviewPage>;
  clearMarketplaceTopicReviews(topicId: string): Promise<{ deleted: number }>;
  publishContentV2Quiz(
    topicId: string,
    quizId: string,
    force?: boolean,
  ): Promise<ContentV2PublishResult>;
  previewContentV2QuizPublish(
    topicId: string,
    quizId: string,
  ): Promise<ContentV2QuizPublishPreview>;
  previewContentV2TopicPublish(topicId: string): Promise<ContentV2TopicPublishPreview>;
  showInFolder(path: string): Promise<void>;
  showContentV3Folder(relativePath: string): Promise<void>;
  showQuizQuestionInFolder(
    manifestPath: string,
    questionNo: number | string,
  ): Promise<void>;
  openQuizSourcePdf(manifestPath: string): Promise<void>; readQuizSourcePdf(manifestPath: string): Promise<Uint8Array>;
  readQuizAsset(manifestPath: string, assetReference: string): Promise<string>;
  saveQuizAsset(manifestPath: string, suggestedName: string, dataUrl: string): Promise<{ reference: string; preview: string }>;
  readQuizSource(manifestPath: string): Promise<string>;
  saveQuizSource(manifestPath: string, source: string): Promise<void>;
  loadQuizQuestions(manifestPath: string): Promise<QuizQuestionRecord[]>;
  /** A content-v3 quiz's saved questions, read only (manifest.json or legacy quiz.json). */
  readSavedQuizQuestions(manifestPath: string): Promise<SavedQuizQuestion[]>;
  loadAlphabetDictionary(manifestPath: string): Promise<AlphabetDictionary>;
  saveAlphabetDictionary(
    manifestPath: string,
    dictionary: AlphabetDictionary,
  ): Promise<AlphabetDictionary>;
  migrateLegacyQuizzes(contestId: string): Promise<QuizMigrationResult>;
  saveQuizQuestion(
    manifestPath: string,
    question: QuizQuestionRecord,
  ): Promise<QuizQuestionRecord>;
  markAllQuizQuestionsReviewed(
    manifestPath: string,
  ): Promise<QuizQuestionRecord[]>;
  markAllContentV2QuizQuestionsReviewed(
    topicId: string,
    quizId: string,
  ): Promise<{ topicId: string; quizId: string; reviewed: number }>;
  createQuizQuestion(
    manifestPath: string,
  ): Promise<{ question: QuizQuestionRecord; snapshot: RepositoryViewData }>;
  reorderQuizQuestions(
    manifestPath: string,
    questionNumbers: string[],
  ): Promise<{ questions: QuizQuestionRecord[]; snapshot: RepositoryViewData }>;
  deleteQuizQuestion(
    manifestPath: string,
    questionNo: string,
  ): Promise<{ questions: QuizQuestionRecord[]; snapshot: RepositoryViewData }>;
  resetQuizQuestion(
    manifestPath: string,
    question: QuizQuestionRecord,
  ): Promise<QuizQuestionRecord>;
  openExternal(url: string): Promise<void>;
  openContentSource(src: string, ownerPath: string): Promise<void>;
  copyText(text: string): Promise<void>;
  resolveYouTubeResources(
    urls: string[],
  ): Promise<Array<{ url: string; title?: string; durationSeconds?: number; error?: string }>>;
  createContest(settings: ContestSettings): Promise<RepositoryViewData>;
  updateContest(
    id: string,
    settings: ContestSettings,
  ): Promise<RepositoryViewData>;
  renameContest(currentId: string, nextId: string): Promise<RepositoryViewData>;
  deleteContest(id: string): Promise<RepositoryViewData>;
  createQuiz(
    contest: string,
    input: QuizCrudInput,
  ): Promise<RepositoryViewData>;
  updateQuiz(
    manifestPath: string,
    input: Omit<QuizCrudInput, "id">,
  ): Promise<RepositoryViewData>;
  deleteQuiz(manifestPath: string): Promise<RepositoryViewData>;
  /** An environment, when given, is used instead of the one Tools is set to (the Dev and Prod pages pass theirs). */
  getAuthState(environment?: WebDeploymentTarget): Promise<AuthState>;
  signIn(email: string, password: string, environment?: WebDeploymentTarget): Promise<AuthState>;
  signInWithProvider(
    provider: "google" | "facebook" | "apple",
    environment?: WebDeploymentTarget,
  ): Promise<AuthState>;
  signOut(): Promise<AuthState>;
  changePassword(password: string): Promise<void>;
  createDynamicQuestionProposal(input: {
    question: QuizQuestionRecord;
    context?: Record<string, unknown>;
    instructions?: string;
  }): Promise<DynamicQuestionProposalResult>;
  fixDynamicQuestion(input: {
    originalQuestion: QuizQuestionRecord;
    currentCode: NonNullable<QuizQuestionRecord["advancedDynamic"]>;
    currentSummary: GetGoDynamicQuestionSummary;
    context?: Record<string, unknown>;
    diagnostics?: string[];
    instructions: string;
  }): Promise<DynamicQuestionFixResult>;
  cancelDynamicQuestionAi(): Promise<void>;
  startAiMigrationJob(input: {
    manifestPath: string;
    context: Record<string, unknown>;
  }): Promise<AiMigrationJob>;
  startTopicAiMigrationJob(input: {
    topicId: string;
    title: string;
  }): Promise<AiMigrationJob>;
  startAllTopicsAiMigrationJob(input: {
    topics: Array<{ topicId: string; title: string }>;
  }): Promise<AiMigrationJob>;
  /** Queues /verify-answer for every static question in the chosen V3 quizzes. */
  startAnswerVerificationJob(input: {
    title: string;
    route: string;
    provider: "auto" | "codex" | "claude-code";
    scope: "all" | "images";
    quizzes: Array<{ topicId: string; quizId: string; title: string }>;
  }): Promise<AiMigrationJob>;
  /** Queues a job converting every reviewed static question in the chosen V3 quizzes to a truly dynamic one. */
  startDynamicConversionJob(input: {
    title: string;
    route: string;
    provider: "auto" | "codex" | "claude-code";
    /** Quizzes converted at the same time, 1 to 4. */
    quizConcurrency?: number;
    quizzes: Array<{ topicId: string; quizId: string; title: string }>;
  }): Promise<AiMigrationJob>;
  /**
   * Queues a job adding context questions to the chosen V3 quizzes and re-solving the questions that use them.
   * Mode "fix" also corrects the contexts a quiz already has, from its source.
   */
  startDetectContextsJob(input: {
    title: string;
    route: string;
    provider: "auto" | "codex" | "claude-code";
    mode?: "fix";
    quizzes: Array<{ topicId: string; quizId: string; title: string }>;
  }): Promise<AiMigrationJob>;
  /** Queues a job formatting the math in every question of the chosen V3 quizzes as LaTeX; changed questions become unreviewed. */
  startConvertLatexJob(input: {
    title: string;
    route: string;
    provider: "auto" | "codex" | "claude-code";
    quizzes: Array<{ topicId: string; quizId: string; title: string }>;
  }): Promise<AiMigrationJob>;
  /** Queues a job correcting wrong letters, signs and formulas from the PDF pages; reviewed questions are never changed. */
  startFixSymbolsJob(input: {
    title: string;
    route: string;
    provider: "auto" | "codex" | "claude-code";
    quizzes: Array<{ topicId: string; quizId: string; title: string }>;
  }): Promise<AiMigrationJob>;
  /** Queues a job giving the answer options of the chosen V3 quizzes their Vietnamese text; review statuses stay as they are. */
  startTranslateChoicesJob(input: {
    title: string;
    route: string;
    provider: "auto" | "codex" | "claude-code";
    quizzes: Array<{ topicId: string; quizId: string; title: string }>;
  }): Promise<AiMigrationJob>;
  /** Queues a job that solves every question of the chosen V3 quizzes without its saved answer; a different result replaces it and the question becomes unreviewed. */
  startAnswerCheckJob(input: {
    title: string;
    route: string;
    provider: "auto" | "codex" | "claude-code";
    quizzes: Array<{ topicId: string; quizId: string; title: string }>;
  }): Promise<AiMigrationJob>;
  loadQuizAnswerChecks(input: { topicId: string; quizId: string }): Promise<import("../../features/ai/domain/answer-checks.js").AnswerCheckEntry[]>;
  /** Gives a question the answer and explanations of one version from `loadQuizAnswerChecks`, if the question still has that `revision`. */
  applyAnswerVersion(input: { topicId: string; quizId: string; questionId: string; versionId: string; revision: string }): Promise<import("../../features/ai/domain/answer-checks.js").AnswerCheckEntry>;
  getAiMigrationJobs(): Promise<AiMigrationJobsSnapshot>;
  startDynamicQuestionAiJob(input: DynamicQuestionAiJobInput): Promise<DynamicQuestionAiJob>;
  chooseQuizSourcePdf(locale: AppSettings["locale"]): Promise<string | null>;
  onDynamicValidation(handler: (input: DynamicValidationInput) => Promise<DynamicValidationResult>): void;
  getDynamicQuestionAiJobs(): Promise<DynamicQuestionAiJobsSnapshot>;
  getDynamicQuestionAiJob(jobId: string): Promise<DynamicQuestionAiJob | null>;
  resolveDynamicQuestionAiJobDraft(jobId: string, resolution: "saved" | "discarded"): Promise<DynamicQuestionAiJob | null>;
  getBackgroundJobs(): Promise<BackgroundJobsSnapshot>;
  /** The page that started a job, or null when unknown (jobs from before this was recorded). */
  getJobSourceRoute(id: string): Promise<string | null>;
  /** Tells the main process which page is open, so jobs started from it can link back. */
  reportRoute(route: string): void;
  startDeployment(operation: DeploymentOperation, component: DeploymentComponent, target: WebDeploymentTarget, product?: DeploymentProduct): Promise<BackgroundJobsSnapshot>; getDeploymentState(target: WebDeploymentTarget): Promise<DeploymentStateSnapshot>;
  runReleaseDoctor(target: Exclude<WebDeploymentTarget, "development">): Promise<ReleaseDoctorSnapshot>; startRelease(target: Exclude<WebDeploymentTarget, "development">, scope: ReleaseScope): Promise<BackgroundJobsSnapshot>; getWebBuildReadiness(): Promise<WebBuildReadiness>; startWebBuild(note?: string): Promise<BackgroundJobsSnapshot>; clearFailedWebBuilds(): Promise<BackgroundJobsSnapshot>; listWebReleases(): Promise<WebReleaseSummary[]>; getWebReleaseReadiness(target: Exclude<WebDeploymentTarget, "development">, releaseId: string): Promise<WebReleaseReadiness>; configureAppleIapSecret(target: Exclude<WebDeploymentTarget, "development">): Promise<void>; configureGooglePlayIapSecret(target: Exclude<WebDeploymentTarget, "development">): Promise<void>; activateWebRelease(target: Exclude<WebDeploymentTarget, "development">, releaseId: string, bypassChecklist?: boolean): Promise<BackgroundJobsSnapshot>; promoteWebRelease(releaseId: string): Promise<BackgroundJobsSnapshot>; deleteWebRelease(releaseId: string): Promise<WebReleaseSummary[]>; rollbackWebRelease(target: Exclude<WebDeploymentTarget, "development">, releaseId: string): Promise<BackgroundJobsSnapshot>;
  updateNativeVersion(increment: "patch" | "minor" | "major"): Promise<NativeVersionState>;
  openNativeProject(platform: "ios" | "android", target: WebDeploymentTarget, product?: DeploymentProduct): Promise<void>;
  getLocalWebRuntime(runtime?: LocalRuntimeId): Promise<LocalWebRuntimeSnapshot>;
  startLocalWebRuntime(runtime?: LocalRuntimeId, target?: WebDeploymentTarget, protocol?: LocalWebProtocol): Promise<LocalWebRuntimeSnapshot>;
  restartLocalWebRuntime(runtime?: LocalRuntimeId, target?: WebDeploymentTarget, protocol?: LocalWebProtocol): Promise<LocalWebRuntimeSnapshot>;
  stopLocalWebRuntime(runtime?: LocalRuntimeId): Promise<LocalWebRuntimeSnapshot>;
  cancelBackgroundJob(jobId: string): Promise<BackgroundJobsSnapshot>;
  pauseBackgroundJob(jobId: string): Promise<BackgroundJobsSnapshot>;
  resumeBackgroundJob(jobId: string): Promise<BackgroundJobsSnapshot>;
  retryBackgroundJobTask(jobId: string, taskId: string): Promise<BackgroundJobsSnapshot>;
  /** Opens a job task's `resultFile` in its default app. */
  openBackgroundJobTaskFile(jobId: string, taskId: string): Promise<void>;
  retryBackgroundJob(jobId: string): Promise<BackgroundJobsSnapshot>;
  deleteBackgroundJob(jobId: string): Promise<BackgroundJobsSnapshot>;
  clearFinishedBackgroundJobs(): Promise<BackgroundJobsSnapshot>;
  startSourcePdfSync(): Promise<BackgroundJobsSnapshot>;
  startArchiveV3Import(request: import("../../features/source-pdf-sync/domain/source-pdf-browser.js").ArchiveImportRequest): Promise<BackgroundJobsSnapshot>;
  listSourcePdfFolder(folder: string): Promise<import("../../features/source-pdf-sync/domain/source-pdf-browser.js").SourcePdfFolderListing>;
  listArchiveImportPapers(): Promise<import("../../features/source-pdf-sync/domain/source-pdf-browser.js").ArchiveImportPaper[]>;
  openSourcePdf(file: string): Promise<void>;
  /** A PDF stored under sources/ (path relative to it), for previews. */
  readSourcePdf(file: string): Promise<Uint8Array>;
  listSourceSites(): Promise<import("../../features/source-sites/domain/source-sites.js").SourceSiteList>;
  getSourceSite(id: string): Promise<import("../../features/source-sites/domain/source-sites.js").SourceSiteDetail>;
  /** Every file the source sites' last scans listed or the archive stores, one per URL, for the search across sites. */
  listAllSourceSiteFiles(): Promise<import("../../features/source-sites/domain/source-file-search.js").SourceFileSearchItem[]>;
  createSourceSite(input: import("../../features/source-sites/domain/source-sites.js").SourceSiteInput): Promise<import("../../features/source-sites/domain/source-sites.js").SourceSite>;
  updateSourceSite(id: string, input: import("../../features/source-sites/domain/source-sites.js").SourceSiteInput): Promise<import("../../features/source-sites/domain/source-sites.js").SourceSite>;
  deleteSourceSite(id: string): Promise<string>;
  rescanSourceSites(ids: string[]): Promise<void>;
  downloadSourceSiteFiles(id: string, urls: string[]): Promise<void>;
  /**
   * Reads source PDFs in a job (titles, exam headings, the exams of a multi-exam PDF): these sites' (every site's when
   * none are given), or with `contest`, the ones that contest needs.
   */
  readSourceSitePdfs(ids?: string[], contest?: string): Promise<void>;
  /** Sets the facts of one source file (its key, or path#a-b for one exam of a PDF) by hand; null clears them. */
  saveSourceFileFacts(key: string, facts: ManualFileFacts | null): Promise<ManualFileFacts | null>;
  /** Adds a value to every source site's dropdowns: a contest, or a grade, round or region of `contest`. */
  addSourceFileValue(fact: import("../../features/source-sites/domain/source-file-vocabulary.js").VocabularyFact, contest: string | undefined, value: string):
    Promise<import("../../features/source-sites/domain/source-file-vocabulary.js").SourceFileVocabulary>;
  openSourceSiteUrl(url: string): Promise<void>;
  setAiMigrationConcurrency(
    concurrency: number,
  ): Promise<AiMigrationJobsSnapshot>;
  cancelAiMigrationJob(jobId: string): Promise<AiMigrationJobsSnapshot>;
}

import type {
  GetGoDynamicQuestionProposal,
  GetGoDynamicQuestionProposalResult,
  GetGoDynamicQuestionFixResult,
  GetGoDynamicQuestionSummary,
} from "@tnp/getgo-logics/authoring";
import type {
  ContentV2Question,
  ContentV2Quiz,
  ContentV2Topic,
} from "../../features/topics/domain/content-v2.js";
