import { promises as fs } from "node:fs";
import path from "node:path";
import type { BackgroundJob } from "../../../shared/domain/models.js";
import type { FirebaseAuthService } from "../../authentication/main/firebase-auth.js";
import { FirebaseEnvironmentClient } from "../../authentication/main/firebase-environment-client.js";
import type { PublishJobManager } from "../../jobs/main/publish-jobs.js";
import { contentV3Paths, type ContentV3DeployScope, type ContentV3DeployState, type ContentV3DeployTarget, type ContentV3FolderRow, type ContentV3ItemRef, type ContentV3QuizPreview, type ContentV3QuizRow } from "../domain/content-v3-deploy.js";

type FirestoreValue = Parameters<typeof decodeFirestoreValue>[0];
import { itemStatus, planDeploy } from "../domain/deploy-plan.js";
import { hashesById, type DeployStateEntry } from "../domain/deploy-state-file.js";
import { scanContentV3Tree, type LocalCatalog, type LocalQuiz } from "./v3-local-catalog.js";
import { QuizContentCache } from "./v3-quiz-content-cache.js";
import { WebpImages } from "./v3-webp-images.js";
import { DeployRecordStore, type DeployRecord } from "./v3-deploy-record.js";
import { deployedFrom, GitDeployState } from "./v3-deploy-state-git.js";
import { commitCatalog, readCatalogHashes, updateQuizCounts } from "./v3-remote-catalog.js";
import { decodeFirestoreValue } from "../../payment-orders/main/billing-order-read-service.js";
import type { QuizPlayerContent } from "../domain/player-payload.js";
import { runContentV3Deploy } from "./v3-deploy-run.js";
import { environmentShortName } from "../../../shared/domain/environments.js";

interface Dependencies {
  auth: FirebaseAuthService;
  jobs: PublishJobManager;
  repositoryRoot(): Promise<string>;
  /** The Tools repository: deploy state is tracked in its configs/deploys, build output goes to its build/. */
  toolsRoot: string;
  userDataPath: string;
}

type Known = Map<string, DeployStateEntry>;

/** Status, Firebase verification and deploys of Content V3 for the Dev and Prod pages. */
export class ContentV3DeployService {
  private readonly records: DeployRecordStore;
  private readonly contentCache: QuizContentCache;
  private readonly webpImages: WebpImages;
  private readonly git: GitDeployState;
  private readonly active = new Map<ContentV3DeployTarget, string>();

  constructor(private readonly dependencies: Dependencies) {
    const directory = path.join(dependencies.userDataPath, "content-v3-deploy");
    this.records = new DeployRecordStore(directory);
    this.webpImages = new WebpImages(path.join(directory, "webp"));
    this.contentCache = new QuizContentCache(path.join(directory, "quiz-content-cache.json"), this.webpImages);
    this.git = new GitDeployState(dependencies.toolsRoot);
  }

  private client(target: ContentV3DeployTarget) {
    return new FirebaseEnvironmentClient(this.dependencies.auth, target);
  }

  private async scan(): Promise<LocalCatalog> {
    const root = path.join(await this.dependencies.repositoryRoot(), "content-v3");
    const catalog = await scanContentV3Tree(root, (directory, quizId, sharedCode) => this.contentCache.summary(directory, quizId, sharedCode));
    await this.contentCache.save();
    return catalog;
  }

  /** The local Content V3 scan, for Bài thi V2 (the V2-format sync) to work from the same view of content-v3. */
  catalog(): Promise<LocalCatalog> {
    return this.scan();
  }

  /** Local content against the deploy state in git (this computer's and the remote branch's). Never reads Firebase. */
  async state(target: ContentV3DeployTarget): Promise<ContentV3DeployState> {
    const client = this.client(target);
    // The fetch takes a second or two of network time, so it runs while the local files are checked.
    const [{ projectId }, user, catalog, known] = await Promise.all([client.target(), client.signedInUser().catch(() => null), this.scan(), this.git.fetch().then(() => this.git.read(target))]);
    return this.view(target, projectId, user?.email ?? null, catalog, known, await this.records.read(projectId));
  }

  private view(target: ContentV3DeployTarget, projectId: string, signedInAs: string | null, catalog: LocalCatalog, known: Known, record: DeployRecord): ContentV3DeployState {
    const hashes = hashesById(known);
    const entryOf = new Map([...known.values()].map((entry) => [`${entry.kind}:${entry.id}`, entry]));
    const hidden = (kind: "folder" | "quiz", id: string) => entryOf.get(`${kind}:${id}`)?.hidden === true;
    const driftFolders = new Set(record.drift.folders);
    const driftQuizzes = new Set(record.drift.quizzes);
    const localFolders = new Set(catalog.folders.map((folder) => folder.id));
    const localQuizzes = new Set(catalog.quizzes.map((quiz) => quiz.id));
    // Deployed items with no local counterpart: tracked in git (deleted or moved locally), or found only by verify.
    const tracked = [...known].filter(([, entry]) => !(entry.kind === "folder" ? localFolders : localQuizzes).has(entry.id));
    const remoteFolders: ContentV3FolderRow[] = [
      ...tracked.filter(([, entry]) => entry.kind === "folder").map(([key, entry]) => ({ id: entry.id, path: key })),
      ...record.firebaseOnly.folders.filter((id) => !localFolders.has(id) && !(id in hashes.folders)).map((id) => ({ id, path: "" })),
    ].map(({ id, path: itemPath }) => ({ kind: "folder", id, parentId: null, path: itemPath, title: itemPath || id, status: "remote-only", drift: driftFolders.has(id), hidden: hidden("folder", id) }));
    const remoteQuizzes: ContentV3QuizRow[] = [
      ...tracked.filter(([, entry]) => entry.kind === "quiz").map(([key, entry]) => ({ id: entry.id, path: key })),
      ...record.firebaseOnly.quizzes.filter((id) => !localQuizzes.has(id) && !(id in hashes.quizzes)).map((id) => ({ id, path: "" })),
    ].map(({ id, path: itemPath }) => ({ kind: "quiz", id, folderId: null, path: itemPath, title: itemPath || id, questionCount: 0, reviewedCount: 0, contentBytes: 0, missingAssets: [], status: "remote-only", drift: driftQuizzes.has(id), hidden: hidden("quiz", id) }));
    return {
      target, projectId, signedInAs, verifiedAt: record.verifiedAt, verifyError: record.verifyError, scannedAt: new Date().toISOString(),
      problems: catalog.problems,
      folders: [...catalog.folders.map((folder): ContentV3FolderRow => ({
        kind: "folder", id: folder.id, parentId: folder.parentId, path: folder.path, title: folder.title,
        status: itemStatus(folder.deployHash, hashes.folders[folder.id]), drift: driftFolders.has(folder.id), hidden: hidden("folder", folder.id),
      })), ...remoteFolders],
      quizzes: [...catalog.quizzes.map((quiz): ContentV3QuizRow => ({
        kind: "quiz", id: quiz.id, folderId: quiz.folderId, path: quiz.path, title: quiz.title,
        questionCount: quiz.questionCount, reviewedCount: quiz.reviewedCount, contentBytes: quiz.contentBytes, missingAssets: quiz.missingAssets,
        ...this.quizStatus(quiz, entryOf.get(`quiz:${quiz.id}`)),
        drift: driftQuizzes.has(quiz.id), hidden: hidden("quiz", quiz.id),
      })), ...remoteQuizzes],
    };
  }

  private quizStatus(quiz: LocalQuiz, entry: DeployStateEntry | undefined) {
    const status = itemStatus(quiz.deployHash, entry?.hash);
    if (status !== "changed") return { status };
    // The deployed player JSON is named by its content hash, so the same path means only the catalog entry changed.
    const deployed = (contentHash: string) => entry?.content === contentV3Paths.quizContent(quiz.id, contentHash);
    if (deployed(quiz.contentHash)) return { status, change: "info" as const };
    return { status, change: quiz.earlierHashes.some(deployed) ? "webp" as const : "content" as const };
  }

  /**
   * Hides deployed items from players (or shows them again) by setting only `hidden` on their catalog documents,
   * then records it in the deploy state in git. Their content stays in Storage, so showing them again is instant.
   */
  async setHidden(target: ContentV3DeployTarget, items: ContentV3ItemRef[], hidden: boolean): Promise<void> {
    // Only the Firebase write is awaited: the deploy state file is written locally and committed and pushed in the
    // background, and nothing is rescanned, so the toggle answers in about a second.
    const client = this.client(target);
    if (!await client.signedInUser()) throw new Error(`Sign in to ${target} first.`);
    const known = await this.git.read(target);
    const wanted = new Set(items.map((item) => `${item.kind}:${item.id}`));
    const deployed = [...known].filter(([, entry]) => wanted.has(`${entry.kind}:${entry.id}`));
    if (!deployed.length) throw new Error("Only synced items can be hidden.");
    await commitCatalog(client, deployed.map(([, entry]) => ({ collection: entry.kind === "folder" ? "folders" as const : "quizzes" as const, id: entry.id, setHidden: hidden })));
    const changes = new Map(deployed.map(([key, entry]) => {
      const { hidden: _previous, ...rest } = entry;
      return [key, { ...rest, ...(hidden ? { hidden: true } : {}), deployedAt: new Date().toISOString(), deployedFrom: deployedFrom() }] as const;
    }));
    await this.git.record(target, changes, "", { commit: false });
    const environment = environmentShortName(target);
    void this.git.record(target, new Map(), `${hidden ? "Hide" : "Show"} ${deployed.length} Content V3 items on ${environment}`).catch(() => undefined);
    // Folders say how many quizzes students can see. If this fails, hiding or showing the same quiz again repeats it.
    if (deployed.some(([, entry]) => entry.kind === "quiz")) await updateQuizCounts(client);
  }

  /**
   * A Storage file by its content-hashed path: from this computer's sync build folder, then the preview cache, and
   * only then downloaded (and cached). The path changes whenever the content does, so a cached copy is always current.
   */
  private async storageFile(target: ContentV3DeployTarget, client: FirebaseEnvironmentClient, objectPath: string): Promise<Buffer> {
    const relative = objectPath.replace(/^getgo-content-v3\//, "");
    const cached = path.join(this.dependencies.userDataPath, "content-v3-preview-cache", target, relative);
    for (const file of [path.join(this.dependencies.toolsRoot, "build", "content-v3", target, relative), cached]) {
      const data = await fs.readFile(file).catch(() => null);
      if (data) return data;
    }
    const data = await client.download(objectPath);
    await fs.mkdir(path.dirname(cached), { recursive: true });
    await fs.writeFile(cached, data);
    return data;
  }

  /**
   * A synced quiz as the app would load it: its catalog document from Firestore and its player JSON from Storage.
   * Images are returned as data URIs (downloaded from Storage when they are separate files) so the preview needs
   * nothing local.
   */
  async preview(target: ContentV3DeployTarget, quizId: string): Promise<ContentV3QuizPreview> {
    const client = this.client(target);
    const { projectId } = await client.target();
    const response = await client.firestore(`/${contentV3Paths.quizzes}/${encodeURIComponent(quizId)}`);
    if (response.status === 404) throw new Error(`“${quizId}” is not in the ${projectId} catalog.`);
    if (!response.ok) throw new Error(`Reading the catalog entry failed (HTTP ${response.status}).`);
    const document = await response.json() as { fields?: Record<string, FirestoreValue> };
    const fields = Object.fromEntries(Object.entries(document.fields ?? {}).map(([key, value]) => [key, decodeFirestoreValue(value)])) as Record<string, unknown>;
    const contentPath = String(fields.contentPath ?? "");
    if (!contentPath) throw new Error("The catalog entry has no content path.");
    const content = JSON.parse((await this.storageFile(target, client, contentPath)).toString("utf8")) as QuizPlayerContent;
    // Separate images download in parallel; each is content-addressed, so the cache never goes stale.
    const images = new Map(await Promise.all(Object.entries(content.assets ?? {}).map(async ([name, asset]) =>
      [name, "dataUri" in asset ? asset.dataUri : asset.webpDataUri ?? `data:${asset.contentType};base64,${(await this.storageFile(target, client, asset.path)).toString("base64")}`] as const)));
    // References keep their size hints (asset:<name>?width=…); the preview looks each name up in `images`.
    const questions = content.questions as Array<Record<string, unknown>>;
    const quizFields = (fields.fields ?? {}) as Record<string, unknown>;
    return {
      quizId, projectId, contentPath, questions, images: Object.fromEntries(images), sharedCode: content.sharedCode ?? "",
      title: typeof quizFields.title === "string" ? quizFields.title : (quizFields.title as { en?: string } | undefined)?.en ?? quizId,
      supportedLanguages: Array.isArray(quizFields.supportedLanguages) ? quizFields.supportedLanguages as Array<"en" | "vi"> : ["en", "vi"],
      hidden: fields.hidden === true,
      deployedAt: typeof fields.deployedAt === "string" ? fields.deployedAt : null,
    };
  }

  /**
   * Reads the deploy hash of every catalog document on the target (one read each) and compares it with the deploy
   * state in git. A document that differs or is missing was changed outside Tools; one git does not know is listed
   * so it can be removed.
   */
  async verify(target: ContentV3DeployTarget): Promise<ContentV3DeployState> {
    const client = this.client(target);
    const { projectId } = await client.target();
    await this.git.fetch(true);
    const hashes = hashesById(await this.git.read(target));
    try {
      const [folders, quizzes] = await Promise.all([readCatalogHashes(client, "folders"), readCatalogHashes(client, "quizzes")]);
      const differs = (known: Record<string, string>, remote: Map<string, string>) => Object.keys(known).filter((id) => remote.get(id) !== known[id]);
      await this.records.update(projectId, (record) => {
        record.drift = { folders: differs(hashes.folders, folders), quizzes: differs(hashes.quizzes, quizzes) };
        record.firebaseOnly = {
          folders: [...folders.keys()].filter((id) => !(id in hashes.folders)),
          quizzes: [...quizzes.keys()].filter((id) => !(id in hashes.quizzes)),
        };
        record.verifiedAt = new Date().toISOString();
        record.verifyError = null;
      });
    } catch (cause) {
      await this.records.update(projectId, (record) => { record.verifyError = cause instanceof Error ? cause.message : String(cause); });
    }
    return this.state(target);
  }

  async deploy(target: ContentV3DeployTarget, scope: ContentV3DeployScope): Promise<BackgroundJob> {
    const running = this.active.get(target);
    if (running) {
      const job = (await this.dependencies.jobs.list()).find((item) => item.id === running && ["queued", "running", "paused"].includes(item.status));
      if (job) return job;
    }
    const client = this.client(target);
    const { projectId } = await client.target();
    if (!await client.signedInUser()) throw new Error(`Sign in to ${target} before deploying.`);
    // Prod is checked against Firebase first, so a deploy never overwrites a change made outside Tools unseen.
    if (target === "production") await this.verify(target);
    else await this.git.fetch(true);
    const [catalog, known, record] = await Promise.all([this.scan(), this.git.read(target), this.records.read(projectId)]);
    const hashes = hashesById(known);
    const plan = planDeploy(catalog.folders, catalog.quizzes, {
      folders: { ...Object.fromEntries(record.firebaseOnly.folders.map((id) => [id, ""])), ...hashes.folders },
      quizzes: { ...Object.fromEntries(record.firebaseOnly.quizzes.map((id) => [id, ""])), ...hashes.quizzes },
    }, scope);
    const environment = environmentShortName(target);
    const job = await this.dependencies.jobs.start({
      name: `Deploy Content V3 to ${environment}`,
      description: `${plan.writeQuizzes.length} quizzes, ${plan.writeFolders.length} folders, ${plan.removeQuizzes.length + plan.removeFolders.length} removals on ${projectId}.`,
      route: `/v2/environments/${target}?tab=quizzes`,
      target,
    }, (control) => runContentV3Deploy({
      client, projectId, target, environment, catalog, known, plan, control,
      records: this.records, git: this.git, webpImages: this.webpImages,
      buildRoot: path.join(this.dependencies.toolsRoot, "build", "content-v3", target),
    }));
    this.active.set(target, job.id);
    return job;
  }
}
