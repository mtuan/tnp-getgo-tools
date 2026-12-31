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
import { buildQuizContent, type LocalCatalog, type LocalQuiz, type LocalQuizAsset } from "./v3-local-catalog.js";
import type { WebpImages } from "./v3-webp-images.js";
import type { DeployRecordStore } from "./v3-deploy-record.js";
import { deployedFrom, type GitDeployState } from "./v3-deploy-state-git.js";
import { commitCatalog, updateQuizCounts } from "./v3-remote-catalog.js";

/** Quizzes deployed at the same time. Each upload is small, so a few in parallel cut the time without straining Firebase. */
const quizConcurrency = 4;
/** Uploads in flight at once, across all quizzes. */
const uploadConcurrency = 24;
/** Storage listings in flight at once (one per quiz). */
const listConcurrency = 8;
/** How long a replaced or removed file stays in Storage before it is deleted, for apps still on the old catalog. */
const retiredGraceMs = 7 * 24 * 60 * 60 * 1000;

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
  webpImages: WebpImages;
  /** build/content-v3/<target>: a copy of every file the deploy uploads, laid out as in Storage. */
  buildRoot: string;
}

/**
 * One sync job, in three phases:
 * 1. Build every quiz to sync into build/content-v3/<target>, several at a time. A quiz that fails to build is
 *    reported and left out; when any failed, the job pauses so the person can continue with the built ones or stop.
 *    A quiz whose player JSON is already in Storage (only its info changed) is not built or uploaded again.
 * 2. Upload the built quizzes (their new images, then their player JSON), several at a time; files already in
 *    Storage are skipped.
 * 3. Write the catalog: folders first (so no quiz points at a missing folder), then the uploaded quizzes, then
 *    removals. Each folder then gets its number of visible quizzes. The deploy state is saved as each part lands and committed at the end, so a cancel, a failure or a
 *    restart keeps whatever reached Firebase.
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
  const save = (items: Array<[string, DeployStateEntry | null]>) => {
    for (const [key, value] of items) changes.set(key, value);
    return run.git.record(run.target, new Map(items), "", { commit: false }).catch(() => undefined);
  };

  // One task per phase, each with its percentage in the label; failed quizzes are listed in the task's details.
  const total = plan.writeQuizzes.length;
  const buildTask = createJobTask("build", `Build ${total} quizzes`);
  const uploadTask = createJobTask("upload", "Upload built quizzes");
  const percent = (done: number, all: number) => `${all ? Math.floor((done / all) * 100) : 100}%`;
  const failures = { build: [] as string[], upload: [] as string[] };
  const warnings: string[] = [];
  let countError = "";
  const catalogTask = createJobTask("catalog", `Catalog: ${plan.writeFolders.length} folders, quizzes uploaded above`);
  const removeCount = plan.removeQuizzes.length + plan.removeFolders.length;
  const removeTask = createJobTask("remove", `Remove ${removeCount} items that no longer exist locally`);
  const countTask = createJobTask("quiz-counts", "Save the number of quizzes in each folder");
  const cleanupTask = createJobTask("cleanup", "Clean up old files in Storage");
  const stateTask = createJobTask("deploy-state", "Commit the deploy state to git");
  const tasks = [buildTask, uploadTask, catalogTask, ...(removeCount ? [removeTask] : []), cleanupTask, countTask, stateTask];
  await control.setTasks(tasks);
  await control.setTotal(total * 2 + tasks.length - 3, "Building");
  try {
    // 1. Build: quick, so one task for all of them.
    const record = await run.records.read(run.projectId);
    const built = new Map<string, BuiltForUpload | "uploaded">();
    let builtCount = 0;
    startJobTask(buildTask);
    buildTask.completed = 0; buildTask.total = total;
    await control.saveTasks();
    await parallel(plan.writeQuizzes, async (id) => {
      const quiz = quizzes.get(id)!;
      try {
        const contentPath = contentV3Paths.quizContent(quiz.id, quiz.contentHash);
        // Content already in Storage (only the quiz info changed): nothing to build or upload.
        if (record.objects[contentPath] || await client.exists(contentPath)) built.set(id, "uploaded");
        else {
          const result = await buildQuiz(run, quiz);
          built.set(id, result);
          if (result.missingAssets.length) warnings.push(`${quiz.path}: missing image files ${result.missingAssets.join(", ")}`);
        }
      } catch (cause) {
        failures.build.push(`${quiz.path}: ${cause instanceof Error ? cause.message : String(cause)}`);
      }
      builtCount += 1;
      buildTask.label = `Build ${total} quizzes · ${percent(builtCount, total)}`;
      // The task's progress bar uses completed / total, the same numbers as the percentage in its label.
      buildTask.completed = builtCount; buildTask.total = total;
      await control.advance(`Building ${percent(builtCount, total)}`);
    });
    const reused = [...built.values()].filter((item) => item === "uploaded").length;
    finishJobTask(buildTask, failures.build.length ? "failed" : "completed", [
      `${built.size - reused} built, ${reused} unchanged (already in Storage), ${failures.build.length} failed`, ...failures.build, ...warnings,
    ]);
    await control.saveTasks();
    if (failures.build.length) {
      if (!built.size) throw new Error("No quiz could be built.");
      await control.waitForDecision(`${failures.build.length} of ${total} quizzes failed to build. Continue to sync the ${built.size} built quizzes, or cancel.`);
    }

    // 2. Upload. Speed comes from keeping many requests in flight across all quizzes (most files are small, so time
    // goes to round trips, not bandwidth) and from one Storage listing per quiz instead of a lookup per file.
    // A quiz's player JSON goes up only after all its images did: a JSON in Storage means the quiz is complete.
    const toUpload = [...built.values()].filter((item): item is BuiltForUpload => item !== "uploaded");
    startJobTask(uploadTask);
    const failedQuizzes = new Map<string, string>();
    let loggedPercent = "";
    // Shows the same text on the task and as the job's current step; the job log gets a line only when the percentage changes.
    const showUpload = async (step: string, completed: number, all: number) => {
      uploadTask.label = `Upload ${toUpload.length} quizzes · ${step}`;
      uploadTask.completed = completed; uploadTask.total = all;
      const logged = `${completed === all ? "end" : percent(completed, all)} ${all}`;
      if (logged === loggedPercent) return control.saveTasks();
      loggedPercent = logged;
      await control.report(`Uploading · ${step}`);
    };
    const known = (await run.records.read(run.projectId)).objects;
    const present = new Set<string>();
    // The upload size is only known after this check, so until then the label counts the quizzes checked.
    let checked = 0;
    const showCheck = () => showUpload(`checking files already in Storage ${percent(checked, toUpload.length)}`, checked, toUpload.length);
    if (toUpload.length) await showCheck();
    await parallel(toUpload, async (item) => {
      // A quiz that cannot be checked is left out like a failed upload; the others go on.
      try { for (const name of await client.list(`getgo-content-v3/quizzes/${item.quiz.id}/`)) present.add(name); }
      catch (cause) { failedQuizzes.set(item.quiz.id, cause instanceof Error ? cause.message : String(cause)); }
      checked += 1;
      await showCheck();
    }, listConcurrency);
    const checkedQuizzes = toUpload.filter((item) => !failedQuizzes.has(item.quiz.id));
    const missing = (objectPath: string) => !known[objectPath] && !present.has(objectPath);
    type Upload = { item: BuiltForUpload; objectPath: string; bytes: number; send(): Promise<void> };
    const assetUploads: Upload[] = checkedQuizzes.flatMap((item) => item.assets.filter((asset) => missing(asset.objectPath!)).map((asset) => ({
      item, objectPath: asset.objectPath!, bytes: asset.bytes,
      send: async () => client.upload(asset.objectPath!, await fs.readFile(asset.file), assetContentType(asset.extension), { cacheControl: contentV3ImmutableCacheControl }),
    })));
    const jsonUpload = (item: BuiltForUpload): Upload => ({
      item, objectPath: item.contentPath, bytes: item.gzipped.byteLength,
      send: () => client.upload(item.contentPath, item.gzipped, "application/json", { cacheControl: contentV3ImmutableCacheControl, contentEncoding: "gzip", metadata: { quizId: item.quiz.id } }),
    });
    const totalBytes = assetUploads.reduce((sum, upload) => sum + upload.bytes, 0)
      + checkedQuizzes.filter((item) => missing(item.contentPath)).reduce((sum, item) => sum + item.gzipped.byteLength, 0);
    const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);
    let sentBytes = 0;
    let lastSaved = 0;
    const done: string[] = [];
    // Progress and the uploaded-files record are saved at most twice a second, not once per file.
    const flush = async (force = false) => {
      if (!force && Date.now() - lastSaved < 500) return;
      lastSaved = Date.now();
      const paths = done.splice(0);
      if (paths.length) await run.records.update(run.projectId, (next) => { for (const objectPath of paths) next.objects[objectPath] = true; });
      await showUpload(`${percent(sentBytes, totalBytes)} · ${megabytes(sentBytes)} of ${megabytes(totalBytes)} MB`, sentBytes, totalBytes);
    };
    const send = async (upload: Upload) => {
      if (failedQuizzes.has(upload.item.quiz.id)) return;
      try { await upload.send(); done.push(upload.objectPath); }
      catch (cause) { failedQuizzes.set(upload.item.quiz.id, cause instanceof Error ? cause.message : String(cause)); }
      sentBytes += upload.bytes;
      await flush();
    };
    await flush(true);
    await parallel(assetUploads, send, uploadConcurrency);
    await parallel(checkedQuizzes.filter((item) => !failedQuizzes.has(item.quiz.id) && missing(item.contentPath)).map(jsonUpload), send, uploadConcurrency);
    await flush(true);
    for (const [id, message] of failedQuizzes) {
      built.delete(id);
      failures.upload.push(`${quizzes.get(id)!.path}: ${message}`);
    }
    finishJobTask(uploadTask, failures.upload.length ? "failed" : "completed", [
      `${toUpload.length - failures.upload.length} quizzes uploaded (${assetUploads.length} images, ${megabytes(totalBytes)} MB), ${failures.upload.length} failed`, ...failures.upload,
    ]);
    await control.advance("Uploaded", total);

    // 3. Catalog: folder logos, folders, then every uploaded quiz, in commits of at most 500 writes.
    startJobTask(catalogTask); await control.saveTasks();
    for (const id of plan.writeFolders) {
      const logo = folders.get(id)!.logo;
      if (!logo?.objectPath || record.objects[logo.objectPath] || await client.exists(logo.objectPath)) continue;
      await client.upload(logo.objectPath, await fs.readFile(logo.file), assetContentType(logo.extension), { cacheControl: contentV3ImmutableCacheControl });
      await run.records.update(run.projectId, (next) => { next.objects[logo.objectPath!] = true; });
    }
    await commitCatalog(client, plan.writeFolders.map((id) => ({ collection: "folders" as const, id, document: folders.get(id)!.document, deployHash: folders.get(id)!.deployHash, ...hidden("folder", id) })));
    await save(plan.writeFolders.map((id) => [folders.get(id)!.path, entry("folder", id, folders.get(id)!.deployHash)]));
    const ready = plan.writeQuizzes.filter((id) => built.has(id));
    for (let start = 0; start < ready.length; start += 500) {
      const batch = ready.slice(start, start + 500).map((id) => quizzes.get(id)!);
      await commitCatalog(client, batch.map((quiz) => ({ collection: "quizzes" as const, id: quiz.id, document: quiz.document, deployHash: quiz.deployHash, ...hidden("quiz", quiz.id) })));
      await save(batch.map((quiz) => [quiz.path, entry("quiz", quiz.id, quiz.deployHash, { content: contentV3Paths.quizContent(quiz.id, quiz.contentHash), questions: quiz.questionCount })]));
    }
    finishJobTask(catalogTask, "completed", [`${plan.writeFolders.length} folders, ${ready.length} quizzes written`]);
    await control.advance("Catalog written");

    if (removeCount) {
      startJobTask(removeTask); await control.saveTasks();
      // Quizzes before folders, so the app never sees a quiz whose folder is gone.
      await commitCatalog(client, plan.removeQuizzes.map((id) => ({ collection: "quizzes" as const, id, remove: true as const })));
      await commitCatalog(client, plan.removeFolders.map((id) => ({ collection: "folders" as const, id, remove: true as const })));
      await save([
        ...plan.removeQuizzes.flatMap((id): Array<[string, null]> => { const key = keyOf("quiz", id); return key ? [[key, null]] : []; }),
        ...plan.removeFolders.flatMap((id): Array<[string, null]> => { const key = keyOf("folder", id); return key ? [[key, null]] : []; }),
      ]);
      await run.records.update(run.projectId, (next) => {
        next.firebaseOnly.quizzes = next.firebaseOnly.quizzes.filter((id) => !plan.removeQuizzes.includes(id));
        next.firebaseOnly.folders = next.firebaseOnly.folders.filter((id) => !plan.removeFolders.includes(id));
      });
      finishJobTask(removeTask, "completed", [...plan.removeQuizzes, ...plan.removeFolders]);
      await control.advance("Removed");
    }

    // 4. Clean up: files of the quizzes written or removed now that their catalog entry no longer uses are retired,
    // and files retired more than a week ago (and still unused) are deleted.
    startJobTask(cleanupTask); await control.saveTasks();
    try {
      finishJobTask(cleanupTask, "completed", await cleanUpStorage(run, [
        ...[...built.values()].filter((item): item is BuiltForUpload => item !== "uploaded" && ready.includes(item.quiz.id))
          .map((item) => ({ quizId: item.quiz.id, keep: new Set([item.contentPath, ...item.assets.map((asset) => asset.objectPath!)]) })),
        ...plan.removeQuizzes.map((quizId) => ({ quizId, keep: new Set<string>() })),
      ]));
    } catch (cause) {
      // Cleanup never fails a sync: the files are only unused, and the next sync tries again.
      finishJobTask(cleanupTask, "failed", [cause instanceof Error ? cause.message : String(cause)]);
    }
    await control.advance("Cleaned up");
  } finally {
    // Commit whatever reached Firebase (already saved to the state files), even after a failure or a cancel.
    for (const task of tasks) if (task.status === "pending" || task.status === "running") if (task !== stateTask && task !== countTask) finishJobTask(task, "skipped");
    // Counted here, so the numbers are also right when the sync stopped after some quizzes were written.
    if (!changes.size) finishJobTask(countTask, "skipped");
    else {
      startJobTask(countTask); await control.saveTasks();
      try { finishJobTask(countTask, "completed", [`${await updateQuizCounts(client)} folders have a new count`]); }
      catch (cause) {
        countError = cause instanceof Error ? cause.message : String(cause);
        finishJobTask(countTask, "failed", [countError]);
      }
    }
    startJobTask(stateTask); await control.saveTasks();
    const deployed = [...changes.values()].filter(Boolean).length;
    const note = await run.git.record(run.target, new Map(), `Sync Content V3 to ${run.environment}: ${deployed} updated, ${changes.size - deployed} removed`)
      .catch((cause) => `Deploy state could not be saved: ${cause instanceof Error ? cause.message : String(cause)}`);
    await run.records.update(run.projectId, (record) => {
      const done = new Set([...changes.values()].flatMap((item) => item ? [item.id] : []));
      record.drift.quizzes = record.drift.quizzes.filter((id) => !done.has(id));
      record.drift.folders = record.drift.folders.filter((id) => !done.has(id));
    });
    finishJobTask(stateTask, note ? "failed" : "completed", [note ?? `${changes.size} entries committed and pushed`]);
    await control.saveTasks();
  }
  const failed = failures.build.length + failures.upload.length;
  if (failed) throw new Error(`${failed} quizzes failed to build or upload. Their tasks list why; they stay Needs sync.`);
  if (countError) throw new Error(`Everything was synced, but the number of quizzes in each folder could not be saved: ${countError} The next sync that changes something saves it again.`);
}

/** Runs `work` for each item, a few at a time; on a cancel every worker finishes its current item before it throws. */
async function parallel<T>(items: T[], work: (item: T) => Promise<void>, concurrency = quizConcurrency) {
  let next = 0;
  const worker = async () => { while (next < items.length) { const index = next++; await work(items[index]); } };
  const settled = await Promise.allSettled(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  const stopped = settled.find((result): result is PromiseRejectedResult => result.status === "rejected");
  if (stopped) throw stopped.reason;
}

interface BuiltForUpload { quiz: LocalQuiz; gzipped: Buffer; contentPath: string; assets: LocalQuizAsset[] }

/** Builds the quiz's player JSON and copies it and its separate images into the build folder. */
async function buildQuiz(run: DeployRun, quiz: LocalQuiz): Promise<BuiltForUpload & { missingAssets: string[] }> {
  const built = await buildQuizContent(quiz.directory, quiz.id, run.webpImages);
  if (built.contentHash !== quiz.contentHash) throw new Error("The quiz changed while it was syncing. Sync it again.");
  const contentPath = contentV3Paths.quizContent(quiz.id, built.contentHash);
  const buildFile = (objectPath: string) => path.join(run.buildRoot, objectPath.replace(/^getgo-content-v3\//, ""));
  await fs.rm(path.dirname(buildFile(contentPath)), { recursive: true, force: true });
  await fs.mkdir(path.dirname(buildFile(contentPath)), { recursive: true });
  await fs.writeFile(buildFile(contentPath), built.content);
  // A WebP copy that is not embedded is a file of its own: uploaded and kept with the original.
  const separate = built.assets.filter((asset) => asset.objectPath).flatMap(({ webp, ...asset }): LocalQuizAsset[] =>
    webp?.objectPath ? [asset, { ...asset, ...webp, extension: ".webp" }] : [asset]);
  for (const asset of separate) {
    await fs.mkdir(path.dirname(buildFile(asset.objectPath!)), { recursive: true });
    await fs.copyFile(asset.file, buildFile(asset.objectPath!));
  }
  // Stored gzip-compressed (about a fifth of the size); browsers and the app's fetch decompress it on download.
  return { quiz, gzipped: gzipSync(built.content), contentPath, assets: separate, missingAssets: built.missingAssets };
}


/** Retires the files under each quiz that `keep` does not list, then deletes files retired longer than the grace period. */
async function cleanUpStorage(run: DeployRun, quizzes: Array<{ quizId: string; keep: Set<string> }>) {
  const { client, projectId } = run;
  const now = Date.now();
  const found: string[] = [];
  for (const { quizId, keep } of quizzes)
    for (const name of await client.list(`getgo-content-v3/quizzes/${quizId}/`)) if (!keep.has(name)) found.push(name);
  const kept = new Set(quizzes.flatMap(({ keep }) => [...keep]));
  const record = await run.records.update(projectId, (next) => {
    next.retired ??= {};
    for (const name of found) next.retired[name] ??= new Date(now).toISOString();
    // A file used again (a quiz changed back) is no longer retired.
    for (const name of kept) delete next.retired[name];
  });
  const due = Object.entries(record.retired ?? {}).filter(([, since]) => now - Date.parse(since) >= retiredGraceMs).map(([name]) => name);
  for (const name of due) await client.remove(name);
  await run.records.update(projectId, (next) => {
    for (const name of due) { delete next.retired?.[name]; delete next.objects[name]; }
  });
  return [`${found.length} unused files found (deleted after 7 days)`, `${due.length} files deleted that were unused for 7 days`];
}
