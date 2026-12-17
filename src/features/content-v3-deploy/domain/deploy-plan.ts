import type { ContentV3DeployScope, ContentV3ItemStatus } from "./content-v3-deploy.js";

export interface PlanFolder { id: string; parentId: string | null; deployHash: string }
export interface PlanQuiz { id: string; folderId: string | null; deployHash: string; questionCount: number; reviewedCount: number }

/** Fully reviewed: every question has its static and dynamic review done. */
/** Every question is reviewed. */
export const quizReviewed = (quiz: { questionCount: number; reviewedCount: number }) => quiz.questionCount > 0 && quiz.reviewedCount === quiz.questionCount;
/** Sync sends it: fully reviewed, and the local build found every image it uses (a missing one blocks it). */
export const quizReady = (quiz: { questionCount: number; reviewedCount: number; missingAssets?: string[] }) => quizReviewed(quiz) && !quiz.missingAssets?.length;
export interface PlanRecord { folders: Record<string, string>; quizzes: Record<string, string> }

export function itemStatus(localHash: string | undefined, deployedHash: string | undefined): ContentV3ItemStatus {
  if (localHash === undefined) return "remote-only";
  if (deployedHash === undefined) return "new";
  return localHash === deployedHash ? "in-sync" : "changed";
}

export interface DeployPlan {
  writeFolders: string[];
  writeQuizzes: string[];
  removeFolders: string[];
  removeQuizzes: string[];
}

/**
 * The catalog changes one deploy makes. Only items that differ from the target are written. A folder or quiz is
 * deployed with any parent folder the target does not have yet, so the app never sees a quiz in a missing folder.
 * Items that exist only in Firebase are removed by "all changes" (Sync) or when listed. Only fully reviewed quizzes
 * are ever written; one that is being reviewed again keeps its last deployed version in Firebase. A folder is
 * created only once a fully reviewed quiz sits somewhere below it; a folder already deployed is updated when it
 * changes.
 */
export function planDeploy(folders: PlanFolder[], quizzes: PlanQuiz[], record: PlanRecord, scope: ContentV3DeployScope): DeployPlan {
  const folderById = new Map(folders.map((folder) => [folder.id, folder]));
  const differs = (kind: "folders" | "quizzes", item: PlanFolder | PlanQuiz) => itemStatus(item.deployHash, record[kind][item.id]) !== "in-sync";
  const withReady = foldersWithReadyQuizzes(folders, quizzes);
  const folderWanted = (folder: PlanFolder) => differs("folders", folder) && (folder.id in record.folders || withReady.has(folder.id));
  const writeFolders = new Set<string>();
  const writeQuizzes = new Set<string>();
  const withAncestors = (folderId: string | null) => {
    for (let current = folderId ? folderById.get(folderId) : undefined; current; current = current.parentId ? folderById.get(current.parentId) : undefined)
      if (folderWanted(current)) writeFolders.add(current.id);
  };
  const remoteFolders = Object.keys(record.folders).filter((id) => !folderById.has(id));
  const localQuizIds = new Set(quizzes.map((quiz) => quiz.id));
  const remoteQuizzes = Object.keys(record.quizzes).filter((id) => !localQuizIds.has(id));
  if (scope.kind === "all-changes") {
    folders.filter(folderWanted).forEach((folder) => writeFolders.add(folder.id));
    quizzes.filter((quiz) => quizReady(quiz) && differs("quizzes", quiz)).forEach((quiz) => writeQuizzes.add(quiz.id));
    return { writeFolders: [...writeFolders], writeQuizzes: [...writeQuizzes], removeFolders: remoteFolders, removeQuizzes: remoteQuizzes };
  }
  const folderIds = new Set(scope.kind === "folder" ? descendants(folders, scope.folderId) : scope.folderIds);
  const quizIds = new Set(scope.kind === "items" ? scope.quizIds : []);
  for (const folder of folders) if (folderIds.has(folder.id)) withAncestors(folder.id);
  for (const quiz of quizzes) {
    if (!quizReady(quiz) || (!quizIds.has(quiz.id) && !(quiz.folderId && folderIds.has(quiz.folderId)))) continue;
    if (differs("quizzes", quiz)) writeQuizzes.add(quiz.id);
    withAncestors(quiz.folderId);
  }
  return {
    writeFolders: [...writeFolders],
    writeQuizzes: [...writeQuizzes],
    removeFolders: remoteFolders.filter((id) => folderIds.has(id)),
    removeQuizzes: remoteQuizzes.filter((id) => quizIds.has(id)),
  };
}

/** IDs of the folders with at least one fully reviewed quiz somewhere below them. */
export function foldersWithReadyQuizzes(folders: Array<{ id: string; parentId: string | null }>, quizzes: Array<{ folderId: string | null } & Parameters<typeof quizReady>[0]>) {
  const parentOf = new Map(folders.map((folder) => [folder.id, folder.parentId]));
  const result = new Set<string>();
  for (const quiz of quizzes) {
    if (!quizReady(quiz)) continue;
    for (let id = quiz.folderId; id && !result.has(id); id = parentOf.get(id) ?? null) result.add(id);
  }
  return result;
}

function descendants(folders: PlanFolder[], rootId: string): string[] {
  const result = [rootId];
  for (let index = 0; index < result.length; index += 1)
    for (const folder of folders) if (folder.parentId === result[index]) result.push(folder.id);
  return result;
}
