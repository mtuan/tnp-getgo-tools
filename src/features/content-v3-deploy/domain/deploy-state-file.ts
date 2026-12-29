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

/**
 * Keeps one entry per folder or quiz: the newest. An item moved to another content folder is synced under its new
 * path while its old path is still listed; Firebase holds one document per ID, so only the last write counts.
 */
export function newestEntryPerItem(entries: Iterable<[string, DeployStateEntry]>): Map<string, DeployStateEntry> {
  const all = [...entries];
  const newest = new Map<string, [string, DeployStateEntry]>();
  for (const item of all) {
    const id = `${item[1].kind}:${item[1].id}`;
    const current = newest.get(id);
    if (!current || current[1].deployedAt < item[1].deployedAt) newest.set(id, item);
  }
  return new Map(all.filter((item) => newest.get(`${item[1].kind}:${item[1].id}`) === item));
}

/** Deploy hashes by catalog ID, for status. */
export function hashesById(entries: Iterable<[string, DeployStateEntry]>) {
  const folders: Record<string, string> = {};
  const quizzes: Record<string, string> = {};
  for (const [, entry] of entries) (entry.kind === "folder" ? folders : quizzes)[entry.id] = entry.hash;
  return { folders, quizzes };
}
