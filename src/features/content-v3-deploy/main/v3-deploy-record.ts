import { promises as fs } from "node:fs";
import path from "node:path";

/**
 * This computer's cache for one Firebase project, kept out of git: Storage objects known to exist (so deploys skip
 * re-uploading them) and the result of the last "Verify with Firebase". What was deployed is tracked in git instead
 * (see GitDeployState).
 */
export interface DeployRecord {
  schemaVersion: 2;
  projectId: string;
  /** Storage object paths known to exist (quiz JSON and assets). */
  objects: Record<string, true>;
  /**
   * Storage objects no catalog entry points at any more (an older version of a quiz, or a removed quiz), with when
   * that was found. They are deleted after a grace period, so an app that loaded the old catalog can still finish.
   */
  retired?: Record<string, string>;
  /** Items whose Firebase document differs from the git-tracked deploy state, found by the last verify. */
  drift: { folders: string[]; quizzes: string[] };
  /** Catalog documents in Firebase that neither the local content nor the deploy state knows, found by the last verify. */
  firebaseOnly: { folders: string[]; quizzes: string[] };
  verifiedAt: string | null;
  verifyError: string | null;
}

export class DeployRecordStore {
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private readonly directory: string) {}

  private file(projectId: string) {
    return path.join(this.directory, `${projectId.replace(/[^A-Za-z0-9_-]/g, "_")}.json`);
  }

  async read(projectId: string): Promise<DeployRecord> {
    const empty: DeployRecord = { schemaVersion: 2, projectId, objects: {}, drift: { folders: [], quizzes: [] }, firebaseOnly: { folders: [], quizzes: [] }, verifiedAt: null, verifyError: null };
    const stored = await fs.readFile(this.file(projectId), "utf8").then((text) => JSON.parse(text) as Partial<DeployRecord>, () => null);
    if (stored?.schemaVersion !== 2) return { ...empty, objects: stored?.objects ?? {} };
    return { ...empty, ...stored };
  }

  /** Reads, changes and writes a record. Updates of one store run one after another, so none is lost. */
  async update(projectId: string, change: (record: DeployRecord) => void): Promise<DeployRecord> {
    const next = this.chain.then(async () => {
      const record = await this.read(projectId);
      change(record);
      await fs.mkdir(this.directory, { recursive: true });
      await fs.writeFile(this.file(projectId), JSON.stringify(record, null, 2), "utf8");
      return record;
    });
    this.chain = next.catch(() => undefined);
    return next;
  }
}
