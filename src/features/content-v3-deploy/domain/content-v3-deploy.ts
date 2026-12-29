import type { BackgroundJob, WebDeploymentTarget } from "../../../shared/domain/models.js";

/** The environments the Dev and Prod pages deploy Content V3 to. */
export type ContentV3DeployTarget = WebDeploymentTarget;

/**
 * Where one item stands on a target, comparing the local repository with the last known Firebase state:
 * - in-sync: Firebase has exactly the local version.
 * - changed: Firebase has an older version (the local item changed since it was deployed).
 * - new: the item exists only locally.
 * - remote-only: the item exists only in Firebase (it was deleted, moved or renamed locally).
 */
export type ContentV3ItemStatus = "in-sync" | "changed" | "new" | "remote-only";

export interface ContentV3FolderRow {
  kind: "folder";
  id: string;
  parentId: string | null;
  /** Path below content-v3, e.g. "IKMC/ikmc-main-cadet". Empty for a folder that exists only in Firebase. */
  path: string;
  title: string;
  status: ContentV3ItemStatus;
  /** Firebase changed after the last deploy or verify from this computer (someone deployed from elsewhere). */
  drift: boolean;
  /** Hidden from players on this environment. */
  hidden: boolean;
}

export interface ContentV3QuizRow {
  kind: "quiz";
  id: string;
  folderId: string | null;
  path: string;
  title: string;
  questionCount: number;
  /** Questions with static and dynamic review done. A quiz is ready when all are, and only ready quizzes go out with folder and all-changes deploys. */
  reviewedCount: number;
  /** Size of the player JSON that deploy uploads, in bytes. */
  contentBytes: number;
  /** Asset references the quiz uses that have no file in its assets folder. */
  missingAssets: string[];
  status: ContentV3ItemStatus;
  drift: boolean;
  hidden: boolean;
  /** For a changed quiz: "info" when only its catalog entry (title, icon, order, folder) changed, "content" when its questions or images did, "webp" when only the way its images are stored did. */
  change?: "content" | "info" | "webp";
}

export interface ContentV3DeployState {
  target: ContentV3DeployTarget;
  projectId: string;
  /** The account signed in to this target, or null when this target has no session yet. */
  signedInAs: string | null;
  folders: ContentV3FolderRow[];
  quizzes: ContentV3QuizRow[];
  /** When Firebase was last read for this target from this computer; null when it never was. */
  verifiedAt: string | null;
  /** Why the last Firebase read failed, if it did. Status then comes from the local record. */
  verifyError: string | null;
  /** Local folders or quizzes that cannot be deployed (invalid or duplicate IDs, unreadable manifests). */
  problems: string[];
  scannedAt: string;
}

/** What one deploy covers: everything that differs, one folder (with what is under it), or listed items. */
export type ContentV3DeployScope =
  | { kind: "all-changes" }
  | { kind: "folder"; folderId: string }
  | { kind: "items"; folderIds: string[]; quizIds: string[] };

export interface ContentV3ItemRef { kind: "folder" | "quiz"; id: string }

export interface ContentV3QuizPreview {
  quizId: string;
  projectId: string;
  title: string;
  supportedLanguages: Array<"en" | "vi">;
  hidden: boolean;
  deployedAt: string | null;
  contentPath: string;
  /** The quiz's shared code for its dynamic questions ("" when none). */
  sharedCode: string;
  /** Every image the quiz refers to, by asset name, as a data URI. */
  images: Record<string, string>;
  /** Player questions, exactly as deployed (images as `asset:<name>` references with their size hints). */
  questions: Array<Record<string, unknown>>;
}

export interface ContentV3DeployDesktopApi {
  /** Local scan plus the last known Firebase state. Never reads Firebase, so it returns at once. */
  getContentV3DeployState(target: ContentV3DeployTarget): Promise<ContentV3DeployState>;
  /** Reads the deploy hashes of every V3 catalog document on the target, records them, and returns the new state. */
  verifyContentV3Deploy(target: ContentV3DeployTarget): Promise<ContentV3DeployState>;
  /** Starts a deploy job, or returns the one already running for the target. */
  deployContentV3(target: ContentV3DeployTarget, scope: ContentV3DeployScope): Promise<BackgroundJob>;
  /** Hides synced folders or quizzes from players on the target, or shows them again, and records it in git. */
  setContentV3Hidden(target: ContentV3DeployTarget, items: ContentV3ItemRef[], hidden: boolean): Promise<void>;
  /** A synced quiz loaded from Firebase (catalog + player JSON + images), as the app would see it. */
  previewContentV3Quiz(target: ContentV3DeployTarget, quizId: string): Promise<ContentV3QuizPreview>;
}

/**
 * Firestore and Storage locations of Content V3. Nothing here is shared with V2 (`getgo-content-v2`).
 * Storage is grouped by quiz ID, not by the local folder path, so moving or renaming a folder only rewrites catalog
 * documents. File names carry a content hash, so a changed file gets a new name and every file can be cached forever.
 */
export const contentV3Paths = {
  folders: "getgo-content-v3/catalog/folders",
  quizzes: "getgo-content-v3/catalog/quizzes",
  quizContent: (quizId: string, contentHash: string) => `getgo-content-v3/quizzes/${quizId}/${contentHash}.json`,
  asset: (quizId: string, fileName: string) => `getgo-content-v3/quizzes/${quizId}/assets/${fileName}`,
  folderAsset: (folderId: string, fileName: string) => `getgo-content-v3/folders/${folderId}/${fileName}`,
};

/** Images up to this size are embedded in the quiz JSON instead of being separate downloads. */
export const contentV3InlineAssetBytes = 8 * 1024;
/**
 * WebP copies up to the limit above are embedded too, even when their originals are larger. Those larger ones may add
 * this much to one quiz in total, smallest first: no question shows before the quiz JSON has loaded.
 */
export const contentV3ExtraInlineBytes = 60 * 1024;

/** Content-addressed files never change under their name, so clients and the CDN may keep them for a year. */
export const contentV3ImmutableCacheControl = "public, max-age=31536000, immutable";
