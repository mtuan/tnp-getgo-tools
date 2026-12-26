import { promises as fs } from "node:fs";
import path from "node:path";
import type { BackgroundJob } from "../../../shared/domain/models.js";
import type { FirebaseAuthService } from "../../authentication/main/firebase-auth.js";
import { FirebaseEnvironmentClient } from "../../authentication/main/firebase-environment-client.js";
import type { PublishJobControl, PublishJobManager } from "../../jobs/main/publish-jobs.js";
import { createJobTask, finishJobTask, startJobTask } from "../../jobs/main/job-task-tracker.js";
import { commitTrackedFiles, deployStateDirectory, gitIn } from "../../deployment/main/git-tracked-state.js";
import { deployedFrom, GitDeployState } from "../../content-v3-deploy/main/v3-deploy-state-git.js";
import { localizedTitle, type LocalCatalog, type LocalQuiz } from "../../content-v3-deploy/main/v3-local-catalog.js";
import { quizReady } from "../../content-v3-deploy/domain/deploy-plan.js";
import { contentV2QuizPublishContractVersion, contentV2TopicPublishContractVersion, hashContentV2, marketplaceContentAccess, sanitizeMarketplaceTopic, withMarketplaceTopicState } from "../../topics/domain/content-v2.js";
import { publishedItemKey, type ContentV2PublishedItem, type ContentV2PublishTargetState, type ContentV2TopicPublishTargetState } from "../../topics/domain/content-v2-publish-state.js";
import { FirestorePublishingService } from "../../topics/main/firestore-publishing.js";
import { syncMarketplaceTopic } from "../../topics/main/marketplace-sync.js";
import { withQuestionAssetDimensions } from "../../topics/main/question-asset-dimensions.js";
import { contentTopicsRoot, withContentDataset } from "../../topics/repository/content-source.js";
import { contentQuizDirectory, contentTopicDirectory, loadContentV2Assets, loadContentV2Question, loadContentV2Quiz, loadContentV2QuizResources, loadContentV2Topic, loadContentV2TopicAssets, loadContentV2WorkspaceFromFiles } from "../../topics/repository/content-v2-repository.js";
import { v2AssetScan } from "./v2-asset-scan.js";
import { parseMarketplaceTopicReviewBackups } from "../../topics/domain/marketplace-reviews.js";
import type { V2FormatTarget, V2FormatTopicStateFile } from "../domain/v2-format-deploy.js";
import type { ContentV3DeployScope, ContentV3DeployState, ContentV3FolderRow, ContentV3ItemStatus, ContentV3QuizRow } from "../../content-v3-deploy/domain/content-v3-deploy.js";
import { environmentDeployName, environmentShortName } from "../../../shared/domain/environments.js";
import type { ContentV3QuizPreview } from "../../content-v3-deploy/domain/content-v3-deploy.js";
import { decodeFirestoreValue } from "../../payment-orders/main/billing-order-read-service.js";
import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js";

type FirestoreDocument = { name: string; fields?: Record<string, Parameters<typeof decodeFirestoreValue>[0]> };
const decodeFields = (document: FirestoreDocument) =>
  Object.fromEntries(Object.entries(document.fields ?? {}).map(([key, value]) => [key, decodeFirestoreValue(value)])) as Record<string, unknown>;
const v2QuizPath = (topicId: string, quizId: string) =>
  `/getgo-content-v2/catalog/topics/${encodeURIComponent(topicId)}/quizzes/${encodeURIComponent(quizId)}`;
const imageTypes: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml" };

/** Every `asset:<name>` a question refers to, anywhere in its fields (images, choices, text, explanation). */
function assetNames(value: unknown, names = new Set<string>()): Set<string> {
  if (typeof value === "string") for (const match of value.matchAll(/asset:[^\s)"'\]]+/g)) names.add(imageAssetPath(match[0]));
  else if (Array.isArray(value)) value.forEach((item) => assetNames(item, names));
  else if (value && typeof value === "object") Object.values(value).forEach((item) => assetNames(item, names));
  return names;
}

interface Dependencies {
  auth: FirebaseAuthService;
  publishing: FirestorePublishingService;
  jobs: PublishJobManager;
  repositoryRoot(): Promise<string>;
  /** The Tools repository: the V2 sync state is tracked in its configs/deploys. */
  toolsRoot: string;
  /** The Content V3 scan (with its content cache), the same one Bài thi V3 uses. */
  catalog(): Promise<LocalCatalog>;
}

const activeStatuses = ["queued", "running", "paused"];
type JsonRecord = Record<string, unknown>;

/** Some quizzes of a topic failed; the rest of the topic, its document and its marketplace entry were synced. */
class QuizFailures extends Error {
  constructor(readonly details: string[]) { super(details.at(-1)); }
}

/** A V3 topic as the scan sees it: its folder and the quizzes directly inside it. */
interface ScannedTopic {
  id: string; title: string; folder: string; path: string; sourceHash: string; quizzes: LocalQuiz[];
  /** Each quiz's V2 marketplace info (listing, pricing, preview), which V3 quizzes do not carry; see `quizMarketplace`. */
  quizMarketplace: Map<string, JsonRecord>;
}

/**
 * Version of how a topic is written to V2. 2: listed and public, ignoring V3's deprecated unlisted and experimental
 * flags. Raising it marks every synced topic as changed, so the next Sync rewrites its documents.
 */
const v2TopicFormat = 2;

const environmentName = environmentShortName;

interface Chosen { topic: ScannedTopic; only?: Set<string> }


/**
 * Bài thi V2: sends Content V3 topics to Firebase in the V2 data format through the content-v2 publish code
 * (FirestorePublishingService), so the documents and Storage paths are exactly what V2 readers expect. Differences
 * from the content-v2 publish, all on purpose: nothing is written into content-v3 (the sync state lives in git in the
 * Tools repository), and quizzes already on V2 that V3 does not have (or has not fully reviewed) are kept and stay
 * listed in their topic, never deleted.
 */
export class V2FormatDeployService {
  private readonly git: ReturnType<typeof gitIn>;
  private readonly fetcher: GitDeployState;
  private readonly active = new Map<V2FormatTarget, string>();
  /** The last Verify of each target: when, which synced quizzes differ on Firebase, or why it failed. */
  private readonly verified = new Map<V2FormatTarget, { at: string; drift: Set<string>; error: string | null }>();

  constructor(private readonly dependencies: Dependencies) {
    this.git = gitIn(dependencies.toolsRoot);
    this.fetcher = new GitDeployState(dependencies.toolsRoot);
  }

  private directory(target: V2FormatTarget) {
    return path.posix.join(deployStateDirectory(environmentDeployName(target)), "content-v2");
  }

  /** This computer's state files merged with the remote branch's, the newer sync of each topic winning. */
  private async readStates(target: V2FormatTarget): Promise<Map<string, V2FormatTopicStateFile>> {
    const directory = this.directory(target);
    const absolute = path.join(this.dependencies.toolsRoot, directory);
    const local = await Promise.all((await fs.readdir(absolute).catch(() => [] as string[])).filter((name) => name.endsWith(".json"))
      .map(async (name) => JSON.parse(await fs.readFile(path.join(absolute, name), "utf8")) as V2FormatTopicStateFile));
    const upstream = await this.git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]).then(({ stdout }) => stdout.trim() || null, () => null);
    const remote = upstream ? await Promise.all((await this.git(["ls-tree", "--name-only", `${upstream}:${directory}`])
      .then(({ stdout }) => stdout.split("\n").filter((name) => name.endsWith(".json")), () => [] as string[]))
      .map(async (name) => JSON.parse((await this.git(["show", `${upstream}:${directory}/${name}`])).stdout) as V2FormatTopicStateFile)) : [];
    const states = new Map<string, V2FormatTopicStateFile>();
    for (const file of [...local, ...remote]) {
      const current = states.get(file.topicId);
      if (!current || current.deployedAt < file.deployedAt) states.set(file.topicId, file);
    }
    return states;
  }

  private async writeState(target: V2FormatTarget, file: V2FormatTopicStateFile) {
    const absolute = path.join(this.dependencies.toolsRoot, this.directory(target));
    await fs.mkdir(absolute, { recursive: true });
    await fs.writeFile(path.join(absolute, `${file.topicId}.json`), `${JSON.stringify(file, null, 2)}\n`, "utf8");
  }

  private async topics(catalog: LocalCatalog): Promise<ScannedTopic[]> {
    const byFolder = new Map<string, LocalQuiz[]>();
    for (const quiz of catalog.quizzes) if (quiz.folderId) byFolder.set(quiz.folderId, [...(byFolder.get(quiz.folderId) ?? []), quiz]);
    return Promise.all(catalog.folders.filter((folder) => byFolder.has(folder.id)).map(async (folder) => {
      const fields = (folder.document.fields ?? {}) as JsonRecord;
      return {
        id: folder.id,
        title: localizedTitle(fields, folder.id),
        folder: folder.path.split("/").slice(0, -1).join(" / "),
        path: folder.path,
        // The V2 writing rules count too: when they change, every topic syncs again once.
        sourceHash: `${folder.deployHash}:${v2TopicFormat}`,
        quizzes: byFolder.get(folder.id)!,
        quizMarketplace: V2FormatDeployService.quizMarketplace(byFolder.get(folder.id)!),
      };
    }));
  }

  /**
   * Each quiz's marketplace info for V2, from its V3 quiz.json only (the source is always content-v3). Listing is
   * deprecated in V3, so every quiz goes to V2 listed; access follows the V3 info, else the topic's.
   */
  private static quizMarketplace(quizzes: LocalQuiz[]) {
    return new Map(quizzes.map((quiz) => [quiz.id, { ...((quiz.document.fields as JsonRecord)?.marketplace as JsonRecord | undefined), state: "listed", listed: true, experimental: false } as JsonRecord]));
  }

  /** Quizzes that go out in the V2 format: fully reviewed, as in Bài thi V3. Listing is deprecated in V3: all go listed. */
  private static ready(topic: ScannedTopic) {
    return topic.quizzes.filter(quizReady);
  }

  /** The topic's own info (title, icon, marketplace) changed since its last V2 sync, or it was never synced. */
  private static topicChanged(topic: ScannedTopic, file: V2FormatTopicStateFile | undefined) {
    return file?.sourceHash !== topic.sourceHash;
  }

  /** Fully reviewed quizzes whose V3 content changed since their last V2 sync, or that were never synced. */
  private static pendingQuizzes(topic: ScannedTopic, file: V2FormatTopicStateFile | undefined) {
    return V2FormatDeployService.ready(topic).filter((quiz) => file?.quizzes[quiz.id]?.sourceHash !== quiz.deployHash);
  }

  /**
   * The same state Bài thi V3 shows (the Quizzes page's folders and quizzes with a Firebase status), so both tabs
   * share one page; only the status differs. V2 has no folders: a folder above a topic is never synced itself, it
   * only rolls up its topics. A topic is "new" until its first V2 sync and "changed" when its own info changed.
   */
  async state(target: V2FormatTarget): Promise<ContentV3DeployState> {
    const client = new FirebaseEnvironmentClient(this.dependencies.auth, target);
    await this.fetcher.fetch();
    const [{ projectId }, user, catalog, states] = await Promise.all([client.target(), client.signedInUser().catch(() => null), this.dependencies.catalog(), this.readStates(target)]);
    const topics = new Map((await this.topics(catalog)).map((topic) => [topic.id, topic]));
    const parentOf = new Map(catalog.folders.map((folder) => [folder.id, folder.parentId]));
    // Folders above a topic that has something for V2 (a synced topic, or a quiz V2 takes) are managed, never pending.
    const managedFolders = new Set<string>();
    for (const topic of topics.values()) {
      if (!states.has(topic.id) && !(V2FormatDeployService.ready(topic).length)) continue;
      for (let id = parentOf.get(topic.id) ?? null; id; id = parentOf.get(id) ?? null) managedFolders.add(id);
    }
    const folders: ContentV3FolderRow[] = catalog.folders.map((folder) => {
      const topic = topics.get(folder.id);
      const file = states.get(folder.id);
      const status: ContentV3ItemStatus = topic
        ? !file ? "new" : V2FormatDeployService.topicChanged(topic, file) ? "changed" : "in-sync"
        : managedFolders.has(folder.id) ? "in-sync" : "new";
      return { kind: "folder", id: folder.id, parentId: folder.parentId, path: folder.path, title: folder.title, status, drift: false, hidden: false };
    });
    const quizzes: ContentV3QuizRow[] = catalog.quizzes.map((quiz) => {
      const topic = quiz.folderId ? topics.get(quiz.folderId) : undefined;
      const file = quiz.folderId ? states.get(quiz.folderId) : undefined;
      const taken = Boolean(topic && V2FormatDeployService.ready(topic).some((item) => item.id === quiz.id));
      const entry = file?.quizzes[quiz.id];
      return {
        kind: "quiz", id: quiz.id, folderId: quiz.folderId, path: quiz.path, title: quiz.title,
        questionCount: quiz.questionCount, reviewedCount: taken ? quiz.reviewedCount : 0, contentBytes: quiz.contentBytes,
        missingAssets: quiz.missingAssets,
        status: !entry ? "new" : entry.sourceHash === quiz.deployHash ? "in-sync" : "changed",
        drift: Boolean(entry && this.verified.get(target)?.drift.has(quiz.id)), hidden: false,
      };
    });
    return {
      target, projectId, signedInAs: user?.email ?? null, folders, quizzes,
      verifiedAt: this.verified.get(target)?.at ?? null, verifyError: this.verified.get(target)?.error ?? null,
      problems: catalog.problems, scannedAt: new Date().toISOString(),
    };
  }

  /**
   * Reads the content hash of every synced quiz's V2 document (one list per topic) and compares it with the sync state
   * in git. A quiz whose document differs or is missing was changed outside this sync and shows as changed on Firebase.
   * Quizzes on V2 that this sync never wrote are left alone, as the sync keeps them.
   */
  async verify(target: V2FormatTarget): Promise<ContentV3DeployState> {
    const client = new FirebaseEnvironmentClient(this.dependencies.auth, target);
    await this.fetcher.fetch(true);
    const states = await this.readStates(target);
    try {
      const drift = new Set<string>();
      await Promise.all([...states.values()].map(async (file) => {
        const remote = new Map<string, string>();
        let pageToken = "";
        do {
          const query = new URLSearchParams({ pageSize: "300", "mask.fieldPaths": "contentHash", ...(pageToken ? { pageToken } : {}) });
          const response = await client.firestore(`/getgo-content-v2/catalog/topics/${encodeURIComponent(file.topicId)}/quizzes?${query}`);
          if (!response.ok) throw new Error(`Reading the quizzes of ${file.topicId} failed (HTTP ${response.status}).`);
          const page = await response.json() as { documents?: FirestoreDocument[]; nextPageToken?: string };
          for (const document of page.documents ?? []) remote.set(decodeURIComponent(document.name.split("/").at(-1) ?? ""), String(decodeFields(document).contentHash ?? ""));
          pageToken = page.nextPageToken ?? "";
        } while (pageToken);
        for (const [quizId, entry] of Object.entries(file.quizzes)) if (remote.get(quizId) !== entry.state.contentHash) drift.add(quizId);
      }));
      this.verified.set(target, { at: new Date().toISOString(), drift, error: null });
    } catch (cause) {
      this.verified.set(target, { at: this.verified.get(target)?.at ?? new Date().toISOString(), drift: this.verified.get(target)?.drift ?? new Set(), error: cause instanceof Error ? cause.message : String(cause) });
    }
    return this.state(target);
  }

  /**
   * A synced quiz as V2 readers load it: its quiz document and question documents from the getgo-content-v2 catalog,
   * and its images from the quiz's (else the topic's) Storage assets folder, as data URIs. Same shape as the Bài thi
   * V3 preview, so both tabs show it with one page. V2 has no hidden flag, so `hidden` is always false. With a
   * `publishedTopicId` (the Market tab), the quiz needs no sync state here: content-v2 may have published it.
   */
  async preview(target: V2FormatTarget, quizId: string, publishedTopicId?: string): Promise<ContentV3QuizPreview> {
    const client = new FirebaseEnvironmentClient(this.dependencies.auth, target);
    const [{ projectId }, states] = await Promise.all([client.target(), this.readStates(target)]);
    const file = [...states.values()].find((item) => quizId in item.quizzes && (!publishedTopicId || item.topicId === publishedTopicId));
    const topicId = publishedTopicId ?? file?.topicId;
    if (!topicId) throw new Error(`“${quizId}” has not been synced to ${projectId} in the V2 format.`);
    const quizPath = v2QuizPath(topicId, quizId);
    const response = await client.firestore(quizPath);
    if (response.status === 404) throw new Error(`“${quizId}” is not in the ${projectId} V2 catalog.`);
    if (!response.ok) throw new Error(`Reading the quiz document failed (HTTP ${response.status}).`);
    const quiz = decodeFields(await response.json() as FirestoreDocument);
    const questions: Array<Record<string, unknown>> = [];
    let pageToken = "";
    do {
      const query = new URLSearchParams({ pageSize: "300", ...(pageToken ? { pageToken } : {}) });
      const page = await client.firestore(`${quizPath}/questions?${query}`);
      if (!page.ok) throw new Error(`Reading the questions failed (HTTP ${page.status}).`);
      const body = await page.json() as { documents?: FirestoreDocument[]; nextPageToken?: string };
      for (const document of body.documents ?? []) questions.push({ id: decodeURIComponent(document.name.split("/").at(-1) ?? ""), ...decodeFields(document) });
      pageToken = body.nextPageToken ?? "";
    } while (pageToken);
    const position = (question: Record<string, unknown>) => Number(question.order ?? question.question_no ?? Number.MAX_SAFE_INTEGER);
    questions.sort((a, b) => position(a) - position(b) || String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
    const base = `getgo-content-v2/topics/${topicId}`;
    const images = Object.fromEntries((await Promise.all([...assetNames(questions)].map(async (name) => {
      const data = await client.download(`${base}/quizzes/${quizId}/assets/${name}`).catch(() => client.download(`${base}/assets/${name}`)).catch(() => null);
      return data ? [[name, `data:${imageTypes[name.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream"};base64,${data.toString("base64")}`] as const] : [];
    }))).flat());
    const title = quiz.title;
    return {
      quizId, projectId, contentPath: quizPath.slice(1), questions, images, sharedCode: typeof quiz.compiledSharedJs === "string" ? quiz.compiledSharedJs : "",
      title: typeof title === "string" ? title : (title as { en?: string } | undefined)?.en ?? quizId,
      supportedLanguages: Array.isArray(quiz.supportedLanguages) ? quiz.supportedLanguages as Array<"en" | "vi"> : ["en", "vi"],
      hidden: false,
      deployedAt: typeof quiz.publishedAt === "string" ? quiz.publishedAt : file?.quizzes[quizId]?.state.publishedAt ?? null,
    };
  }

  /**
   * The content-v2 publish records of a topic that was published from content-v2 before, for this project. The first
   * V2 sync of such a topic starts from them, so it only sends what differs and removes files V3 no longer uses.
   * Read only: content-v2 is never written.
   */
  private async seed(topicId: string, projectId: string): Promise<Pick<V2FormatTopicStateFile, "topic" | "quizzes">> {
    const root = await this.dependencies.repositoryRoot();
    const topicDirectory = path.join(contentTopicsRoot(root), topicId);
    const read = async (file: string) => JSON.parse(await fs.readFile(file, "utf8").catch(() => "null")) as { targets?: Record<string, unknown> } | null;
    const topic = (await read(path.join(topicDirectory, "publish-state.json")))?.targets?.[projectId] as ContentV2TopicPublishTargetState | undefined;
    const quizzes: V2FormatTopicStateFile["quizzes"] = {};
    for (const quizId of await fs.readdir(path.join(topicDirectory, "quizzes")).catch(() => [] as string[])) {
      const state = (await read(path.join(topicDirectory, "quizzes", quizId, "publish-state.json")))?.targets?.[projectId] as ContentV2PublishTargetState | undefined;
      if (state) quizzes[quizId] = { sourceHash: "", state };
    }
    return { topic: topic ?? null, quizzes };
  }

  /**
   * Starts a V2 sync of the given scope, the same scopes Bài thi V3 uses: everything that differs, a folder (its
   * topics), or listed items (a quiz goes with its topic, which is synced for that quiz only).
   */
  async deploy(target: V2FormatTarget, scope: ContentV3DeployScope): Promise<BackgroundJob> {
    const running = this.active.get(target);
    if (running) {
      const job = (await this.dependencies.jobs.list()).find((item) => item.id === running && activeStatuses.includes(item.status));
      if (job) return job;
    }
    const { auth } = this.dependencies;
    // The V2 publish code writes to the environment its auth is set to: pinned to this page's, whatever Tools is set to.
    const publishingTarget = await auth.forEnvironment(target).publishingTarget();
    const client = new FirebaseEnvironmentClient(auth, target);
    if (!await client.signedInUser()) throw new Error(`Sign in to ${target} before syncing.`);
    await this.fetcher.fetch(true);
    const [catalog, states] = await Promise.all([this.dependencies.catalog(), this.readStates(target)]);
    const topics = await this.topics(catalog);
    const parentOf = new Map(catalog.folders.map((folder) => [folder.id, folder.parentId]));
    const within = (id: string, ancestor: string) => {
      for (let current: string | null | undefined = id; current; current = parentOf.get(current)) if (current === ancestor) return true;
      return false;
    };
    const quizTopic = new Map(catalog.quizzes.map((quiz) => [quiz.id, quiz.folderId]));
    const chosen: Chosen[] = [];
    for (const topic of topics) {
      const file = states.get(topic.id);
      let only: Set<string> | undefined;
      if (scope.kind === "folder" && !within(topic.id, scope.folderId)) continue;
      if (scope.kind === "items") {
        const whole = scope.folderIds.some((folderId) => within(topic.id, folderId));
        const picked = scope.quizIds.filter((quizId) => quizTopic.get(quizId) === topic.id);
        if (!whole && !picked.length) continue;
        if (!whole) only = new Set(picked);
      }
      const pending = V2FormatDeployService.pendingQuizzes(topic, file).filter((quiz) => !only || only.has(quiz.id));
      // A topic with nothing for V2 yet (no quiz it takes, never synced) is left alone.
      const managed = Boolean(file) || V2FormatDeployService.ready(topic).length > 0;
      if (managed && (pending.length || V2FormatDeployService.topicChanged(topic, file))) chosen.push({ topic, only });
    }
    if (!chosen.length) throw new Error("Nothing to sync: everything chosen is already synced in the V2 format.");
    const environment = environmentName(target);
    const projectId = publishingTarget.projectId;
    const job = await this.dependencies.jobs.start({
      name: `Sync Quizzes V2 to ${environment}`,
      description: `${chosen.length} V3 topics into the V2 collections on ${projectId}.`,
      route: `/v2/environments/${target}?tab=quizzes-v2`,
      target,
    }, (control) => this.run(target, projectId, chosen, states, control));
    this.active.set(target, job.id);
    return job;
  }

  private async run(target: V2FormatTarget, projectId: string, chosen: Chosen[], states: Map<string, V2FormatTopicStateFile>, control: PublishJobControl) {
    const topics = chosen.map((item) => item.topic);
    const tasks = topics.map((topic) => createJobTask(topic.id, `${topic.folder ? `${topic.folder} / ` : ""}${topic.title}`));
    const buildTask = createJobTask("build", "Build every quiz locally");
    const stateTask = createJobTask("deploy-state", "Commit the V2 sync state to git");
    await control.setTasks([buildTask, ...tasks, stateTask]);
    // Build phase first: nothing is uploaded until every quiz has been built, and one that fails is left out.
    startJobTask(buildTask);
    await control.saveTasks();
    let buildFailures: Map<string, Map<string, string>>;
    try {
      buildFailures = await this.build(chosen, states, async (done, total) => { buildTask.completed = done; buildTask.total = total; await control.saveTasks(); }, control);
    } catch (cause) {
      finishJobTask(buildTask, cause instanceof Error && cause.message === "Publish job was cancelled." ? "cancelled" : "failed", [cause instanceof Error ? cause.message : String(cause)]);
      await control.saveTasks();
      throw cause;
    }
    const brokenCount = [...buildFailures.values()].reduce((sum, item) => sum + item.size, 0);
    finishJobTask(buildTask, "completed", brokenCount ? [`${brokenCount} quizzes did not build and will not be sent: ${[...buildFailures.values()].flatMap((item) => [...item.keys()]).join(", ")}`] : []);
    await control.saveTasks();
    const work = chosen.map(({ topic, only }) => V2FormatDeployService.pendingQuizzes(topic, states.get(topic.id))
      .filter((quiz) => !only || only.has(quiz.id)).length + 1);
    await control.setTotal(work.reduce((sum, count) => sum + count, 0) + 1, "Syncing");
    const written: string[] = [];
    const failed: string[] = [];
    let stopped = false;
    for (const [index, topic] of topics.entries()) {
      await control.checkpoint();
      const task = tasks[index];
      startJobTask(task);
      written.push(`${topic.id}.json`);
      task.completed = 0; task.total = work[index];
      await control.saveTasks();
      try {
        const details = await this.syncTopic(target, projectId, topic, chosen[index].only, { failures: buildFailures.get(topic.id) ?? new Map() }, states.get(topic.id), control, async (done) => {
          task.completed = done;
          await control.saveTasks();
        });
        finishJobTask(task, "completed", details);
      } catch (cause) {
        // Stop means stop: the topics done so far keep their state, and that state is still committed below.
        if (cause instanceof Error && cause.message === "Publish job was cancelled.") { finishJobTask(task, "cancelled"); stopped = true; }
        else {
        failed.push(topic.id);
        finishJobTask(task, "failed", cause instanceof QuizFailures ? cause.details : [cause instanceof Error ? cause.message : String(cause)]);
        }
      }
      await control.saveTasks();
      if (stopped) break;
    }
    startJobTask(stateTask);
    await control.saveTasks();
    const directory = this.directory(target);
    // A topic that failed part way still saved the quizzes it sent, so its file goes in too.
    const saved = (await Promise.all(written.map(async (name) => await fs.access(path.join(this.dependencies.toolsRoot, directory, name)).then(() => name, () => null))))
      .filter((name): name is string => Boolean(name));
    const note = saved.length
      ? await commitTrackedFiles(this.dependencies.toolsRoot, saved.map((name) => path.posix.join(directory, name)),
        `Sync Quizzes V2 to ${environmentName(target)}: ${saved.length} topics`)
      : null;
    finishJobTask(stateTask, note ? "failed" : "completed", note ? [note] : []);
    await control.saveTasks();
    if (stopped) throw new Error("Publish job was cancelled.");
    await control.advance("Done");
    if (failed.length) throw new Error(`${failed.length} of ${topics.length} topics failed: ${failed.join(", ")}. The others are synced.`);
    return { synced: topics.length - failed.length };
  }

  /**
   * One topic, in the order the content-v2 topic publish uses: changed quizzes (documents, questions, assets), then
   * topic assets, then the topic document, then the marketplace document, so a catalog entry never points at
   * content that is not there yet. Returns the task's details.
   */
  /** A quiz in the V2 format, read from content-v3: its document, questions, resources and asset files. No upload. */
  private async prepareQuiz(root: string, scanned: ScannedTopic, content: Awaited<ReturnType<typeof loadContentV2WorkspaceFromFiles>>["content"], quizId: string) {
    const quiz = { ...await loadContentV2Quiz(root, scanned.id, quizId), marketplace: scanned.quizMarketplace.get(quizId) as never };
    const questionIds = content.questions
      .filter((question) => question.topicId === scanned.id && question.quizId === quizId)
      .sort((left, right) => left.order - right.order)
      .map((question) => question.id);
    const [rawQuestions, resources] = await Promise.all([
      Promise.all(questionIds.map((questionId) => loadContentV2Question(root, scanned.id, quizId, questionId))),
      loadContentV2QuizResources(root, scanned.id, quiz),
    ]);
    const questions = await Promise.all(rawQuestions.map((question) => withQuestionAssetDimensions(root, scanned.id, quizId, question)));
    // The V2 asset loader takes every "asset:" string as a file to upload, so it gets the content players see: no
    // review history (old text names images that are gone), and a dynamic question's image templates expanded.
    const assetScan = await v2AssetScan(contentQuizDirectory(root, scanned.id, quizId), contentTopicDirectory(root, scanned.id), { quiz, questions, resources });
    const assets = await loadContentV2Assets(root, scanned.id, quizId, assetScan, false);
    return { quiz, questions, resources, assets };
  }

  /**
   * Build phase: builds every quiz the job would send, locally, before anything is uploaded. A quiz that does not
   * build (a missing image, a bad question) is left out of the upload and reported on its topic.
   */
  private async build(chosen: Chosen[], states: Map<string, V2FormatTopicStateFile>, progress: (done: number, total: number) => Promise<void>, control: PublishJobControl) {
    const root = await this.dependencies.repositoryRoot();
    const failures = new Map<string, Map<string, string>>();
    const lists = chosen.map(({ topic, only }) => V2FormatDeployService.pendingQuizzes(topic, states.get(topic.id)).filter((quiz) => !only || only.has(quiz.id)));
    const total = lists.reduce((sum, list) => sum + list.length, 0);
    let done = 0;
    for (const [index, { topic }] of chosen.entries()) {
      const topicFailures = new Map<string, string>();
      failures.set(topic.id, topicFailures);
      if (!lists[index].length) continue;
      await withContentDataset(root, "v3", async () => {
        const content = (await loadContentV2WorkspaceFromFiles(root, { topicId: topic.id })).content;
        for (const quiz of lists[index]) {
          await control.checkpoint();
          await this.prepareQuiz(root, topic, content, quiz.id).catch((cause) => { topicFailures.set(quiz.id, cause instanceof Error ? cause.message : String(cause)); });
          done += 1;
          await progress(done, total);
        }
      });
    }
    return failures;
  }

  private async syncTopic(target: V2FormatTarget, projectId: string, scanned: ScannedTopic, only: Set<string> | undefined, built: { failures: Map<string, string> }, previous: V2FormatTopicStateFile | undefined,
    control: PublishJobControl, progress: (done: number) => Promise<void>): Promise<string[]> {
    const publishing = new FirestorePublishingService(this.dependencies.auth.forEnvironment(target));
    const root = await this.dependencies.repositoryRoot();
    const base = previous ?? { ...await this.seed(scanned.id, projectId), sourceHash: "" };
    const next: V2FormatTopicStateFile = {
      topicId: scanned.id, deployedAt: previous?.deployedAt ?? "", deployedFrom: deployedFrom(),
      sourceHash: previous?.sourceHash ?? "", topic: base.topic, quizzes: { ...base.quizzes },
    };
    const save = () => this.writeState(target, { ...next, deployedAt: new Date().toISOString() });
    const ready = V2FormatDeployService.ready(scanned);
    const readyIds = new Set(ready.map((quiz) => quiz.id));
    const sourceHashes = new Map(ready.map((quiz) => [quiz.id, quiz.deployHash]));
    const pending = new Set(V2FormatDeployService.pendingQuizzes(scanned, previous).filter((quiz) => !only || only.has(quiz.id)).map((quiz) => quiz.id));
    return withContentDataset(root, "v3", async () => {
      const content = (await loadContentV2WorkspaceFromFiles(root, { topicId: scanned.id })).content;
      const summary = content.topics.find((item) => item.id === scanned.id);
      if (!summary) throw new Error(`Topic ${scanned.id} could not be read from content-v3.`);
      const loaded = await loadContentV2Topic(root, scanned.id);
      // Listing and experimental are deprecated in V3: the topic goes to V2 listed and public (not admins only).
      const topic = { ...loaded, marketplace: { ...withMarketplaceTopicState(loaded.marketplace, "listed"), experimental: false } };
      const topicAccess = marketplaceContentAccess(topic.marketplace);
      const quizzes = content.quizzes.filter((quiz) => quiz.topicId === scanned.id && readyIds.has(quiz.id))
        .sort((left, right) => left.order - right.order || left.id.localeCompare(right.id));
      let done = 0;
      let changedItems = 0;
      const failures: string[] = [];
      // Quizzes the build phase could not build were never sent: reported here as skipped, not as failures.
      const skipped = [...built.failures].filter(([id]) => pending.has(id)).map(([id, message]) => `${id}: ${message}`);
      for (const quizSummary of quizzes.filter((quiz) => pending.has(quiz.id) && !built.failures.has(quiz.id))) {
        await control.checkpoint();
        try {
          const { quiz, questions, resources, assets } = await this.prepareQuiz(root, scanned, content, quizSummary.id);
          const previousQuiz = next.quizzes[quizSummary.id]?.state;
          const result = await publishing.publishContentV2Quiz(
            scanned.id, quiz, topicAccess, questions, resources, assets, quizSummary.localHash, previousQuiz, undefined, 0,
            Boolean(previousQuiz) && previousQuiz!.publishContractVersion !== contentV2QuizPublishContractVersion,
          );
          changedItems += result.changedItemCount + result.removedItemCount;
          next.quizzes[quizSummary.id] = {
            sourceHash: sourceHashes.get(quizSummary.id)!,
            state: {
              publishContractVersion: contentV2QuizPublishContractVersion, environment: result.environment, projectId: result.projectId,
              contentHash: result.contentHash, publishedAt: result.publishedAt, items: result.items,
            },
          };
          // Saved after every quiz, so a stopped or failed job does not send it again next time.
          await save();
        } catch (cause) {
          if (cause instanceof Error && cause.message === "Publish job was cancelled.") throw cause;
          // One quiz that cannot be published (a missing image, say) does not hold back the rest of its topic.
          failures.push(`${quizSummary.id}: ${cause instanceof Error ? cause.message : String(cause)}`);
        }
        done += 1;
        await progress(done);
        await control.advance(`${scanned.title}: quiz ${done} of ${pending.size}`);
      }
      await control.checkpoint();
      const topicAssetItems = await publishing.uploadContentV2TopicAssets(scanned.id, await loadContentV2TopicAssets(root, topic, false), undefined, next.topic ?? undefined);
      // Quizzes already on V2 stay listed: V3's fully reviewed quizzes first, then the ones V3 does not send.
      const remoteQuizIds = await publishing.staleContentV2TopicQuizIds(scanned.id, []);
      const kept = remoteQuizIds.filter((id) => !readyIds.has(id));
      // A quiz that failed is listed only if an earlier sync put it on Firebase (its last good version stays).
      const listed = quizzes.filter((quiz) => next.quizzes[quiz.id]?.state);
      const quizIds = [...listed.map((quiz) => quiz.id), ...kept];
      const topicResult = await publishing.publishContentV2Topic(topic, summary.localHash, quizIds);
      const marketState = "listed" as const;
      const marketTopic = { ...topic, marketplace: withMarketplaceTopicState(topic.marketplace, marketState) };
      const marketplaceHash = hashContentV2(sanitizeMarketplaceTopic(marketTopic));
      const freeQuizCount = listed.filter((quiz) => marketplaceContentAccess(scanned.quizMarketplace.get(quiz.id) as never, topicAccess) === "free").length;
      // Reviews come from the V3 topic folder's reviews.json, like everything else this sync sends.
      const reviews = await fs.readFile(path.join(root, "content-v3", scanned.path, "reviews.json"), "utf8")
        .then((text) => parseMarketplaceTopicReviewBackups(JSON.parse(text)), (cause: NodeJS.ErrnoException) => { if (cause.code === "ENOENT") return []; throw cause; });
      const marketplaceResult = await syncMarketplaceTopic(publishing, marketTopic, marketplaceHash, marketState, quizIds.length, freeQuizCount, reviews);
      const topicDocument: ContentV2PublishedItem = { kind: "firestore-document", path: `/getgo-content-v2/catalog/topics/${encodeURIComponent(scanned.id)}`, hash: topicResult.contentHash };
      const marketplaceDocument: ContentV2PublishedItem = { kind: "firestore-document", path: `/getgo-marketplace-topics/${encodeURIComponent(scanned.id)}`, hash: marketplaceResult.contentHash };
      next.topic = {
        publishContractVersion: contentV2TopicPublishContractVersion, environment: target, projectId,
        contentHash: topicResult.contentHash, marketplaceContentHash: marketplaceResult.contentHash, publishedAt: marketplaceResult.publishedAt,
        items: { ...topicAssetItems, [publishedItemKey(topicDocument)]: topicDocument, [publishedItemKey(marketplaceDocument)]: marketplaceDocument },
      };
      next.sourceHash = scanned.sourceHash;
      await save();
      done += 1;
      await progress(done);
      await control.advance(`${scanned.title}: topic and marketplace`);
      const details = [
        `${pending.size - skipped.length - failures.length} quizzes sent (${changedItems} documents and files changed), ${listed.length} listed from V3`,
        ...(skipped.length ? [`${skipped.length} quizzes skipped because they did not build (fix them and sync again):`, ...skipped] : []),
        ...(kept.length ? [`Kept on V2 (not in V3 or not fully reviewed): ${kept.join(", ")}`] : []),
      ];
      // Only an upload that went wrong fails the topic; a quiz skipped at build is reported in the details.
      if (failures.length) throw new QuizFailures([...details, `${failures.length} quizzes failed to upload:`, ...failures]);
      return details;
    });
  }
}
