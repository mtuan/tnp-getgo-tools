import type { ContentV3DeployState, ContentV3FolderRow, ContentV3QuizRow } from "./content-v3-deploy.js";

export type DeployTreeRow = (ContentV3FolderRow & { pending: number; quizCount: number }) | ContentV3QuizRow;
export interface DeployTreeNode { row: DeployTreeRow; children?: DeployTreeNode[] }

/**
 * The Dev and Prod pages' tree: folders hold their sub-folders, then their quizzes. Each folder counts the items
 * below it (itself included) that differ from the target, so a collapsed folder still says what needs deploying.
 * Items that exist only in Firebase sit at the top level, because Firebase no longer has a local place for them.
 */
export function deployTree(state: Pick<ContentV3DeployState, "folders" | "quizzes">): DeployTreeNode[] {
  const childFolders = new Map<string | null, ContentV3FolderRow[]>();
  for (const folder of state.folders) childFolders.set(folder.parentId, [...childFolders.get(folder.parentId) ?? [], folder]);
  const childQuizzes = new Map<string | null, ContentV3QuizRow[]>();
  for (const quiz of state.quizzes) childQuizzes.set(quiz.folderId, [...childQuizzes.get(quiz.folderId) ?? [], quiz]);
  const build = (folder: ContentV3FolderRow): DeployTreeNode => {
    const folders = (childFolders.get(folder.id) ?? []).map(build);
    const quizzes = (childQuizzes.get(folder.id) ?? []).map((quiz) => ({ row: quiz }));
    const below = folders.map((node) => node.row as ContentV3FolderRow & { pending: number; quizCount: number });
    const pending = (folder.status === "in-sync" ? 0 : 1)
      + below.reduce((sum, row) => sum + row.pending, 0)
      + quizzes.filter((node) => node.row.status !== "in-sync").length;
    const quizCount = quizzes.length + below.reduce((sum, row) => sum + row.quizCount, 0);
    const children = [...folders, ...quizzes];
    return { row: { ...folder, pending, quizCount }, ...(children.length ? { children } : {}) };
  };
  const known = new Set(state.folders.map((folder) => folder.id));
  const roots = state.folders.filter((folder) => folder.parentId === null || !known.has(folder.parentId)).map(build);
  const orphanQuizzes = state.quizzes.filter((quiz) => quiz.folderId === null || !known.has(quiz.folderId)).map((quiz) => ({ row: quiz }));
  return [...roots, ...orphanQuizzes];
}

export function pendingCount(state: Pick<ContentV3DeployState, "folders" | "quizzes">) {
  return [...state.folders, ...state.quizzes].filter((item) => item.status !== "in-sync").length;
}

/**
 * One level of the tree, for the folder-by-folder view: the folder at a content path ("" is the top) and the
 * rows directly inside it. Returns null when no local folder has that path (it was renamed or deleted).
 */
export function deployLevel(tree: DeployTreeNode[], folderPath: string): { folder: DeployTreeNode | null; rows: DeployTreeRow[] } | null {
  if (!folderPath) return { folder: null, rows: tree.map((node) => node.row) };
  const find = (nodes: DeployTreeNode[]): DeployTreeNode | null => {
    for (const node of nodes) {
      if (node.row.kind !== "folder") continue;
      if (node.row.path === folderPath) return node;
      if (folderPath.startsWith(`${node.row.path}/`) && node.children) { const found = find(node.children); if (found) return found; }
    }
    return null;
  };
  const folder = find(tree);
  return folder ? { folder, rows: (folder.children ?? []).map((node) => node.row) } : null;
}
