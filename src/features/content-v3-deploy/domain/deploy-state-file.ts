/** One deployed folder or quiz, as the git-tracked deploy state records it. */
export interface DeployStateEntry {
  kind: "folder" | "quiz";
  id: string;
  /** The deploy hash of the catalog document that was written. */
  hash: string;
  /** Quiz only: the Storage object of the player JSON. */
  content?: string;
  questions?: number;
  /** Hidden from players on this environment: the catalog document has `hidden: true`. Kept when the item is synced again. */
  hidden?: boolean;
  deployedAt: string;
  deployedFrom: string;
}

/** A state file: content-v3 path → entry. */
export type DeployStateFile = Record<string, DeployStateEntry>;

/** Entries live in one file per top-level content-v3 folder, so a deploy of IKMC only changes IKMC.json. */
export function stateFileName(contentPath: string) {
  const top = contentPath.split("/")[0] || "_root";
  return `${top.replace(/[^A-Za-z0-9._-]/g, "_")}.json`;
}

export function mergeStateFiles(files: DeployStateFile[]): DeployStateFile {
  const merged: DeployStateFile = {};
  for (const file of files) for (const [key, entry] of Object.entries(file)) {
    if (!merged[key] || merged[key].deployedAt < entry.deployedAt) merged[key] = entry;
  }
  return merged;
}

/** Deploy hashes by catalog ID, for status. */
export function hashesById(entries: Iterable<[string, DeployStateEntry]>) {
  const folders: Record<string, string> = {};
  const quizzes: Record<string, string> = {};
  for (const [, entry] of entries) (entry.kind === "folder" ? folders : quizzes)[entry.id] = entry.hash;
  return { folders, quizzes };
}
