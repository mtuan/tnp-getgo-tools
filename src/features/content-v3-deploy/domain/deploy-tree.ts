import type { ContentV3DeployState, ContentV3FolderRow, ContentV3QuizRow } from "./content-v3-deploy.js";
import { foldersWithReadyQuizzes, quizReady } from "./deploy-plan.js";

/** What Sync would write or remove: folders that differ, fully reviewed quizzes that differ, and items gone locally. */
const pendingQuiz = (quiz: ContentV3QuizRow) => quiz.status !== "in-sync" && (quiz.status === "remote-only" || quizReady(quiz));

export type DeployFolderNode = ContentV3FolderRow & {
  /** Items below (the folder included) that Sync would write or remove: their sum, then by kind. */
  pending: number;
  pendingFolders: number;
  pendingQuizzes: number;
  quizCount: number;
  /** Fully reviewed quizzes below, which Sync would send. */
  readyQuizzes: number;
  /** Sync manages it: it holds a fully reviewed quiz somewhere below, or it is already in Firebase. */
  managed: boolean;
};
export type DeployTreeRow = DeployFolderNode | ContentV3QuizRow;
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
  const withReady = foldersWithReadyQuizzes(state.folders, state.quizzes);
  const build = (folder: ContentV3FolderRow): DeployTreeNode => {
    const folders = (childFolders.get(folder.id) ?? []).map(build);
    const quizzes = (childQuizzes.get(folder.id) ?? []).map((quiz) => ({ row: quiz }));
    const below = folders.map((node) => node.row as DeployFolderNode);
    const managed = withReady.has(folder.id) || folder.status !== "new";
    const pendingFolders = (folder.status === "in-sync" || !managed ? 0 : 1) + below.reduce((sum, row) => sum + row.pendingFolders, 0);
    const pendingQuizzes = quizzes.filter((node) => pendingQuiz(node.row as ContentV3QuizRow)).length + below.reduce((sum, row) => sum + row.pendingQuizzes, 0);
    const pending = pendingFolders + pendingQuizzes;
    const quizCount = quizzes.length + below.reduce((sum, row) => sum + row.quizCount, 0);
    const readyQuizzes = quizzes.filter((node) => quizReady(node.row as ContentV3QuizRow)).length + below.reduce((sum, row) => sum + row.readyQuizzes, 0);
    const children = [...folders, ...quizzes];
    return { row: { ...folder, pending, pendingFolders, pendingQuizzes, quizCount, readyQuizzes, managed }, ...(children.length ? { children } : {}) };
  };
  const known = new Set(state.folders.map((folder) => folder.id));
  const roots = state.folders.filter((folder) => folder.parentId === null || !known.has(folder.parentId)).map(build);
  const orphanQuizzes = state.quizzes.filter((quiz) => quiz.folderId === null || !known.has(quiz.folderId)).map((quiz) => ({ row: quiz }));
  return [...roots, ...orphanQuizzes];
}

export function pendingCount(state: Pick<ContentV3DeployState, "folders" | "quizzes">) {
  const withReady = foldersWithReadyQuizzes(state.folders, state.quizzes);
  return {
    folders: state.folders.filter((item) => item.status !== "in-sync" && (item.status !== "new" || withReady.has(item.id))).length,
    quizzes: state.quizzes.filter(pendingQuiz).length,
  };
}

/** Content paths as the Quizzes page names them: relative to content-v3, without the legacy "topics/" level. */
const quizzesPagePath = (value: string) => value.replace(/^topics\//, "");

/**
 * Deploy rows keyed the way the Quizzes page's folder table keys its rows, so the Dev and Prod pages can add
 * deploy columns to that same table: `folder:<path>` for folders and topics, `quiz:<topic path>/<quiz id>`.
 */
export function deployRowsByPath(tree: DeployTreeNode[]): Map<string, DeployTreeRow> {
  const rows = new Map<string, DeployTreeRow>();
  const visit = (nodes: DeployTreeNode[], parentPath: string) => {
    for (const { row, children } of nodes) {
      if (row.kind === "quiz") { rows.set(`quiz:${parentPath}/${row.id}`, row); continue; }
      const path = quizzesPagePath(row.path);
      rows.set(`folder:${path}`, row);
      if (children) visit(children, path);
    }
  };
  visit(tree, "");
  return rows;
}
