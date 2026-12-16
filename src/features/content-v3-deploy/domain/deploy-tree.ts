import type { ContentV3DeployState, ContentV3FolderRow, ContentV3QuizRow } from "./content-v3-deploy.js";
import { quizReady } from "./deploy-plan.js";

/** What Sync would write or remove: folders that differ, fully reviewed quizzes that differ, and items gone locally. */
const pendingQuiz = (quiz: ContentV3QuizRow) => quiz.status !== "in-sync" && (quiz.status === "remote-only" || quizReady(quiz));

/** What is below a folder, for its status column. */
export interface DeployCounts {
  /** Fully reviewed quizzes never deployed here. */
  notDeployed: number;
  /** Fully reviewed quizzes that changed since their deploy. */
  changed: number;
  /** Deployed quizzes changed and not fully reviewed again: Firebase keeps their last deployed version. */
  reviewing: number;
  /** Hidden folders and quizzes. */
  hidden: number;
}

export type DeployFolderNode = ContentV3FolderRow & { pending: number; quizCount: number; counts: DeployCounts };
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
  const build = (folder: ContentV3FolderRow): DeployTreeNode => {
    const folders = (childFolders.get(folder.id) ?? []).map(build);
    const quizzes = (childQuizzes.get(folder.id) ?? []).map((quiz) => ({ row: quiz }));
    const below = folders.map((node) => node.row as DeployFolderNode);
    const quizRows = quizzes.map((node) => node.row);
    const sum = (key: keyof DeployCounts, own: number) => own + below.reduce((total, row) => total + row.counts[key], 0);
    const counts: DeployCounts = {
      notDeployed: sum("notDeployed", quizRows.filter((quiz) => quiz.status === "new" && quizReady(quiz)).length),
      changed: sum("changed", quizRows.filter((quiz) => quiz.status === "changed" && quizReady(quiz)).length),
      reviewing: sum("reviewing", quizRows.filter((quiz) => quiz.status === "changed" && !quizReady(quiz)).length),
      hidden: sum("hidden", quizRows.filter((quiz) => quiz.hidden).length + below.filter((row) => row.hidden).length),
    };
    const pending = (folder.status === "in-sync" ? 0 : 1)
      + below.reduce((sum, row) => sum + row.pending, 0)
      + quizzes.filter((node) => pendingQuiz(node.row as ContentV3QuizRow)).length;
    const quizCount = quizzes.length + below.reduce((sum, row) => sum + row.quizCount, 0);
    const children = [...folders, ...quizzes];
    return { row: { ...folder, pending, quizCount, counts }, ...(children.length ? { children } : {}) };
  };
  const known = new Set(state.folders.map((folder) => folder.id));
  const roots = state.folders.filter((folder) => folder.parentId === null || !known.has(folder.parentId)).map(build);
  const orphanQuizzes = state.quizzes.filter((quiz) => quiz.folderId === null || !known.has(quiz.folderId)).map((quiz) => ({ row: quiz }));
  return [...roots, ...orphanQuizzes];
}

export function pendingCount(state: Pick<ContentV3DeployState, "folders" | "quizzes">) {
  return state.folders.filter((item) => item.status !== "in-sync").length + state.quizzes.filter(pendingQuiz).length;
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
