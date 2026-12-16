import { promises as fs } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import type { FirebaseEnvironmentClient } from "../../authentication/main/firebase-environment-client.js";
import type { PublishJobControl } from "../../jobs/main/publish-jobs.js";
import { createJobTask, finishJobTask, startJobTask } from "../../jobs/main/job-task-tracker.js";
import { contentV3ImmutableCacheControl, contentV3Paths, type ContentV3DeployTarget } from "../domain/content-v3-deploy.js";
import type { DeployPlan } from "../domain/deploy-plan.js";
import type { DeployStateEntry } from "../domain/deploy-state-file.js";
import { assetContentType } from "../domain/player-payload.js";
import { buildQuizContent, type LocalCatalog, type LocalQuiz } from "./v3-local-catalog.js";
import type { DeployRecordStore } from "./v3-deploy-record.js";
import { deployedFrom, type GitDeployState } from "./v3-deploy-state-git.js";
import { commitCatalog } from "./v3-remote-catalog.js";

/** Quizzes deployed at the same time. Each upload is small, so a few in parallel cut the time without straining Firebase. */
const quizConcurrency = 4;

export interface DeployRun {
  client: FirebaseEnvironmentClient;
  projectId: string;
  target: ContentV3DeployTarget;
  environment: string;
  catalog: LocalCatalog;
  known: Map<string, DeployStateEntry>;
  plan: DeployPlan;
  control: PublishJobControl;
  records: DeployRecordStore;
  git: GitDeployState;
  /** build/content-v3/<target>: a copy of every file the deploy uploads, laid out as in Storage. */
  buildRoot: string;
}

/**
 * One deploy job: folders first (so no quiz points at a missing folder), then one task per quiz, then removals,
 * then the deploy state is committed to git. A failed quiz does not stop the others; whatever succeeded is recorded.
 */
export async function runContentV3Deploy(run: DeployRun) {
  const { client, plan, control, catalog, known } = run;
  const quizzes = new Map(catalog.quizzes.map((quiz) => [quiz.id, quiz]));
  const folders = new Map(catalog.folders.map((folder) => [folder.id, folder]));
  const keyOf = (kind: "folder" | "quiz", id: string) => [...known].find(([, entry]) => entry.kind === kind && entry.id === id)?.[0];
  // Hidden items stay hidden when they are written again.
  const hiddenIds = new Set([...known.values()].filter((item) => item.hidden).map((item) => `${item.kind}:${item.id}`));
  const hidden = (kind: "folder" | "quiz", id: string) => hiddenIds.has(`${kind}:${id}`) ? { hidden: true } : {};
  const changes = new Map<string, DeployStateEntry | null>();
  const entry = (kind: "folder" | "quiz", id: string, hash: string, extra: Partial<DeployStateEntry> = {}): DeployStateEntry =>
    ({ kind, id, hash, ...hidden(kind, id), ...extra, deployedAt: new Date().toISOString(), deployedFrom: deployedFrom() });

  const folderTask = createJobTask("folders", `Folders: ${plan.writeFolders.length} to write`);
  const quizTasks = plan.writeQuizzes.map((id) => createJobTask(`quiz:${id}`, quizzes.get(id)?.path ?? id));
  const removeCount = plan.removeQuizzes.length + plan.removeFolders.length;
  const removeTask = createJobTask("remove", `Remove ${removeCount} items that no longer exist locally`);
  const stateTask = createJobTask("deploy-state", "Record the deploy state in git");
  const tasks = [folderTask, ...quizTasks, ...(removeCount ? [removeTask] : []), stateTask];
  await control.setTasks(tasks);
  await control.setTotal(tasks.length, "Deploying");
  try {
    startJobTask(folderTask); await control.saveTasks();
    // Folder logos first, so no folder document points at a missing image.
    const record = await run.records.read(run.projectId);
    for (const id of plan.writeFolders) {
      const logo = folders.get(id)!.logo;
      if (!logo?.objectPath || record.objects[logo.objectPath] || await client.exists(logo.objectPath)) continue;
      await client.upload(logo.objectPath, await fs.readFile(logo.file), assetContentType(logo.extension), { cacheControl: contentV3ImmutableCacheControl });
      await run.records.update(run.projectId, (next) => { next.objects[logo.objectPath!] = true; });
    }
    await commitCatalog(client, plan.writeFolders.map((id) => ({ collection: "folders" as const, id, document: folders.get(id)!.document, deployHash: folders.get(id)!.deployHash, ...hidden("folder", id) })));
    for (const id of plan.writeFolders) changes.set(folders.get(id)!.path, entry("folder", id, folders.get(id)!.deployHash));
    await run.git.record(run.target, new Map(changes), "", { commit: false }).catch(() => undefined);
    finishJobTask(folderTask, "completed", plan.writeFolders.map((id) => folders.get(id)!.path));
    await control.advance("Folders deployed");

    // Several quizzes at once: each is its own files and catalog document, and the shared records are serialized.
    let next = 0;
    const worker = async () => {
      while (next < plan.writeQuizzes.length) {
        const index = next++;
        const id = plan.writeQuizzes[index];
        const task = quizTasks[index];
        const quiz = quizzes.get(id)!;
        startJobTask(task); await control.saveTasks();
        try {
          const { details, contentPath, questions } = await deployQuiz(run, quiz, hiddenIds.has(`quiz:${id}`));
          const done = entry("quiz", id, quiz.deployHash, { content: contentPath, questions });
          changes.set(quiz.path, done);
          // Saved (not committed) as soon as it lands, so a restart or crash mid-deploy loses nothing.
          await run.git.record(run.target, new Map([[quiz.path, done]]), "", { commit: false }).catch(() => undefined);
          finishJobTask(task, "completed", details);
        } catch (cause) {
          finishJobTask(task, "failed", [cause instanceof Error ? cause.message : String(cause)]);
        }
        await control.advance(`Deployed ${quiz.path}`);
      }
    };
    // Wait for every worker (each stops after its current quiz on cancel) before recording, then pass a cancel on.
    const settled = await Promise.allSettled(Array.from({ length: Math.min(quizConcurrency, plan.writeQuizzes.length) }, worker));
    const stopped = settled.find((result): result is PromiseRejectedResult => result.status === "rejected");
    if (stopped) throw stopped.reason;

    if (removeCount) {
      startJobTask(removeTask); await control.saveTasks();
      // Quizzes before folders, so the app never sees a quiz whose folder is gone.
      await commitCatalog(client, plan.removeQuizzes.map((id) => ({ collection: "quizzes" as const, id, remove: true as const })));
      await commitCatalog(client, plan.removeFolders.map((id) => ({ collection: "folders" as const, id, remove: true as const })));
      for (const id of plan.removeQuizzes) { const key = keyOf("quiz", id); if (key) changes.set(key, null); }
      for (const id of plan.removeFolders) { const key = keyOf("folder", id); if (key) changes.set(key, null); }
      await run.records.update(run.projectId, (record) => {
        record.firebaseOnly.quizzes = record.firebaseOnly.quizzes.filter((id) => !plan.removeQuizzes.includes(id));
        record.firebaseOnly.folders = record.firebaseOnly.folders.filter((id) => !plan.removeFolders.includes(id));
      });
      finishJobTask(removeTask, "completed", [...plan.removeQuizzes, ...plan.removeFolders]);
      await control.advance("Removed");
    }
  } finally {
    // Record whatever reached Firebase, even when a later step failed or the job was cancelled.
    startJobTask(stateTask); await control.saveTasks();
    const deployed = [...changes.values()].filter(Boolean).length;
    const note = await run.git.record(run.target, changes, `Deploy Content V3 to ${run.environment}: ${deployed} updated, ${changes.size - deployed} removed`)
      .catch((cause) => `Deploy state could not be saved: ${cause instanceof Error ? cause.message : String(cause)}`);
    await run.records.update(run.projectId, (record) => {
      const done = new Set([...changes.values()].flatMap((item) => item ? [item.id] : []));
      record.drift.quizzes = record.drift.quizzes.filter((id) => !done.has(id));
      record.drift.folders = record.drift.folders.filter((id) => !done.has(id));
    });
    finishJobTask(stateTask, note ? "failed" : "completed", [note ?? `${changes.size} entries committed and pushed`]);
    await control.saveTasks();
  }
  const failed = quizTasks.filter((task) => task.status === "failed").length;
  if (failed) throw new Error(`${failed} of ${quizTasks.length} quizzes failed to deploy. Open each failed task for its error.`);
}

/** Writes the quiz's build folder, uploads its separate assets and its player JSON, then updates its catalog document. */
async function deployQuiz(run: DeployRun, quiz: LocalQuiz, hidden: boolean) {
  const { client, projectId } = run;
  const built = await buildQuizContent(quiz.directory, quiz.id);
  if (built.contentHash !== quiz.contentHash) throw new Error("The quiz changed while it was deploying. Deploy it again.");
  const contentPath = contentV3Paths.quizContent(quiz.id, built.contentHash);
  const buildFile = (objectPath: string) => path.join(run.buildRoot, objectPath.replace(/^getgo-content-v3\//, ""));
  await fs.rm(path.dirname(buildFile(contentPath)), { recursive: true, force: true });
  await fs.mkdir(path.dirname(buildFile(contentPath)), { recursive: true });
  await fs.writeFile(buildFile(contentPath), built.content);
  const record = await run.records.read(projectId);
  const separate = built.assets.filter((asset) => asset.objectPath);
  let uploaded = 0;
  for (const asset of separate) {
    const objectPath = asset.objectPath!;
    const data = await fs.readFile(asset.file);
    await fs.mkdir(path.dirname(buildFile(objectPath)), { recursive: true });
    await fs.writeFile(buildFile(objectPath), data);
    if (record.objects[objectPath] || await client.exists(objectPath)) continue;
    await client.upload(objectPath, data, assetContentType(asset.extension), { cacheControl: contentV3ImmutableCacheControl });
    uploaded += 1;
    await run.records.update(projectId, (next) => { next.objects[objectPath] = true; });
  }
  if (!record.objects[contentPath] && !await client.exists(contentPath))
    // Stored gzip-compressed (about a fifth of the size); browsers and the app's fetch decompress it on download.
    await client.upload(contentPath, gzipSync(built.content), "application/json", { cacheControl: contentV3ImmutableCacheControl, contentEncoding: "gzip", metadata: { quizId: quiz.id } });
  await commitCatalog(client, [{ collection: "quizzes", id: quiz.id, document: quiz.document, deployHash: quiz.deployHash, hidden }]);
  await run.records.update(projectId, (next) => { next.objects[contentPath] = true; });
  return {
    contentPath,
    questions: built.questionCount,
    details: [
      `${built.questionCount} questions, ${Math.ceil(built.content.byteLength / 1024)} KB player JSON`,
      `${built.assets.length - separate.length} small images inside the JSON, ${separate.length} separate (${uploaded} uploaded)`,
      ...(built.missingAssets.length ? [`Missing image files: ${built.missingAssets.join(", ")}`] : []),
    ],
  };
}
