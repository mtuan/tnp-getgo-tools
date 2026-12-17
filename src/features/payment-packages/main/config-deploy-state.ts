import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AppSettings, ConfigDeployEntry, ConfigDeployItemId } from "../../../shared/domain/models.js";
import { commitTrackedFiles, deployStateDirectory } from "../../deployment/main/git-tracked-state.js";
import { environmentDeployName } from "../../../shared/domain/environments.js";

const targetNames = { development: environmentDeployName("development"), staging: environmentDeployName("staging"), production: environmentDeployName("production") } satisfies Record<AppSettings["environment"], string>;

/** The hash of exactly what a sync publishes to one environment, so a change to another environment's items doesn't count. */
export function configHash(published: unknown) {
  return createHash("sha256").update(JSON.stringify(published)).digest("hex").slice(0, 20);
}

/**
 * What each environment last received of the configurations Tools syncs (payment packages, sale events), tracked in
 * git at configs/deploys/<target>/deploy-state/configs.json next to the backend and Content V3 deploy state.
 */
export class ConfigDeployState {
  constructor(private readonly toolsRoot: string) {}

  private relativePath(environment: AppSettings["environment"]) {
    return path.posix.join(deployStateDirectory(targetNames[environment]), "configs.json");
  }

  async read(environment: AppSettings["environment"]): Promise<Partial<Record<ConfigDeployItemId, ConfigDeployEntry>>> {
    try { return JSON.parse(await fs.readFile(path.join(this.toolsRoot, this.relativePath(environment)), "utf8")); }
    catch { return {}; }
  }

  /** Records a sync and commits and pushes it. Returns null when shared, or a note on what is left to do by hand. */
  async record(environment: AppSettings["environment"], id: ConfigDeployItemId, hash: string, count: number) {
    const current = await this.read(environment);
    current[id] = { hash, count, deployedAt: new Date().toISOString(), deployedFrom: os.hostname().replace(/\.local$/, "") };
    const relative = this.relativePath(environment);
    const file = path.join(this.toolsRoot, relative);
    await fs.mkdir(path.dirname(file), { recursive: true });
    const sorted = Object.fromEntries(Object.keys(current).sort().map((key) => [key, current[key as ConfigDeployItemId]]));
    await fs.writeFile(file, `${JSON.stringify(sorted, null, 2)}\n`, "utf8");
    return commitTrackedFiles(this.toolsRoot, [relative], `Sync ${id} to ${environment}`);
  }
}
