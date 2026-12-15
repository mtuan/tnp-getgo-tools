import path from "node:path";
import type { BackgroundJob } from "../../../shared/domain/models.js";
import type { FirebaseAuthService } from "../../authentication/main/firebase-auth.js";
import { FirebaseEnvironmentClient } from "../../authentication/main/firebase-environment-client.js";
import type { PublishJobManager } from "../../jobs/main/publish-jobs.js";
import type { ContentV3DeployScope, ContentV3DeployState, ContentV3DeployTarget, ContentV3FolderRow, ContentV3QuizRow } from "../domain/content-v3-deploy.js";
import { itemStatus, planDeploy } from "../domain/deploy-plan.js";
import { hashesById, type DeployStateEntry } from "../domain/deploy-state-file.js";
import { scanContentV3Tree, type LocalCatalog } from "./v3-local-catalog.js";
import { QuizContentCache } from "./v3-quiz-content-cache.js";
import { DeployRecordStore, type DeployRecord } from "./v3-deploy-record.js";
import { GitDeployState } from "./v3-deploy-state-git.js";
import { readCatalogHashes } from "./v3-remote-catalog.js";
import { runContentV3Deploy } from "./v3-deploy-run.js";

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
  private readonly git: GitDeployState;
  private readonly active = new Map<ContentV3DeployTarget, string>();

  constructor(private readonly dependencies: Dependencies) {
    const directory = path.join(dependencies.userDataPath, "content-v3-deploy");
    this.records = new DeployRecordStore(directory);
    this.contentCache = new QuizContentCache(path.join(directory, "quiz-content-cache.json"));
    this.git = new GitDeployState(dependencies.toolsRoot);
  }

  private client(target: ContentV3DeployTarget) {
    return new FirebaseEnvironmentClient(this.dependencies.auth, target);
  }

  private async scan(): Promise<LocalCatalog> {
    const root = path.join(await this.dependencies.repositoryRoot(), "content-v3");
    const catalog = await scanContentV3Tree(root, (directory, quizId) => this.contentCache.summary(directory, quizId));
    await this.contentCache.save();
    return catalog;
  }

  /** Local content against the deploy state in git (this computer's and the remote branch's). Never reads Firebase. */
  async state(target: ContentV3DeployTarget): Promise<ContentV3DeployState> {
    const client = this.client(target);
    await this.git.fetch();
    const [{ projectId }, user, catalog, known] = await Promise.all([client.target(), client.signedInUser().catch(() => null), this.scan(), this.git.read(target)]);
    return this.view(target, projectId, user?.email ?? null, catalog, known, await this.records.read(projectId));
  }

  private view(target: ContentV3DeployTarget, projectId: string, signedInAs: string | null, catalog: LocalCatalog, known: Known, record: DeployRecord): ContentV3DeployState {
    const hashes = hashesById(known);
    const driftFolders = new Set(record.drift.folders);
    const driftQuizzes = new Set(record.drift.quizzes);
    const localFolders = new Set(catalog.folders.map((folder) => folder.id));
    const localQuizzes = new Set(catalog.quizzes.map((quiz) => quiz.id));
    // Deployed items with no local counterpart: tracked in git (deleted or moved locally), or found only by verify.
    const tracked = [...known].filter(([, entry]) => !(entry.kind === "folder" ? localFolders : localQuizzes).has(entry.id));
    const remoteFolders: ContentV3FolderRow[] = [
      ...tracked.filter(([, entry]) => entry.kind === "folder").map(([key, entry]) => ({ id: entry.id, path: key })),
      ...record.firebaseOnly.folders.filter((id) => !localFolders.has(id) && !(id in hashes.folders)).map((id) => ({ id, path: "" })),
    ].map(({ id, path: itemPath }) => ({ kind: "folder", id, parentId: null, path: itemPath, title: itemPath || id, status: "remote-only", drift: driftFolders.has(id) }));
    const remoteQuizzes: ContentV3QuizRow[] = [
      ...tracked.filter(([, entry]) => entry.kind === "quiz").map(([key, entry]) => ({ id: entry.id, path: key })),
      ...record.firebaseOnly.quizzes.filter((id) => !localQuizzes.has(id) && !(id in hashes.quizzes)).map((id) => ({ id, path: "" })),
    ].map(({ id, path: itemPath }) => ({ kind: "quiz", id, folderId: null, path: itemPath, title: itemPath || id, questionCount: 0, reviewedCount: 0, contentBytes: 0, missingAssets: [], status: "remote-only", drift: driftQuizzes.has(id) }));
    return {
      target, projectId, signedInAs, verifiedAt: record.verifiedAt, verifyError: record.verifyError, scannedAt: new Date().toISOString(),
      problems: catalog.problems,
      folders: [...catalog.folders.map((folder): ContentV3FolderRow => ({
        kind: "folder", id: folder.id, parentId: folder.parentId, path: folder.path, title: folder.title,
        status: itemStatus(folder.deployHash, hashes.folders[folder.id]), drift: driftFolders.has(folder.id),
      })), ...remoteFolders],
      quizzes: [...catalog.quizzes.map((quiz): ContentV3QuizRow => ({
        kind: "quiz", id: quiz.id, folderId: quiz.folderId, path: quiz.path, title: quiz.title,
        questionCount: quiz.questionCount, reviewedCount: quiz.reviewedCount, contentBytes: quiz.contentBytes, missingAssets: quiz.missingAssets,
        status: itemStatus(quiz.deployHash, hashes.quizzes[quiz.id]), drift: driftQuizzes.has(quiz.id),
      })), ...remoteQuizzes],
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
    const environment = target === "production" ? "Prod" : "Dev";
    const job = await this.dependencies.jobs.start({
      name: `Deploy Content V3 to ${environment}`,
      description: `${plan.writeQuizzes.length} quizzes, ${plan.writeFolders.length} folders, ${plan.removeQuizzes.length + plan.removeFolders.length} removals on ${projectId}.`,
      route: `/v2/environments/${target}?tab=quizzes`,
      target,
    }, (control) => runContentV3Deploy({
      client, projectId, target, environment, catalog, known, plan, control,
      records: this.records, git: this.git,
      buildRoot: path.join(this.dependencies.toolsRoot, "build", "content-v3", target),
    }));
    this.active.set(target, job.id);
    return job;
  }
}
