import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { buildQuizContent, type BuiltQuizSummary } from "./v3-local-catalog.js";
import type { WebpImages } from "./v3-webp-images.js";

const schemaVersion = 6;

type Entry = BuiltQuizSummary & { fingerprint: string };

/**
 * Remembers each quiz's player-content hash by a fingerprint of its question and asset files (names, sizes, modified
 * times) and its shared code, so the Dev and Prod pages only rebuild the quizzes whose content changed instead of
 * reading thousands of question files. Other manifest edits (title, rounds, metadata) never change the content.
 */
export class QuizContentCache {
  private entries: Record<string, Entry> | null = null;
  private loading: Promise<Record<string, Entry>> | null = null;
  private dirty = false;

  constructor(private readonly file: string, private readonly webpImages?: WebpImages) {}

  /** One shared read: quizzes are checked in parallel, and a second read would drop entries the first ones added. */
  private load() {
    // Entries from an older schema lack fields or use another fingerprint, so they are rebuilt.
    return this.loading ??= fs.readFile(this.file, "utf8").then((text) => {
      const stored = JSON.parse(text) as { schemaVersion?: number; entries?: Record<string, Entry> };
      return stored.schemaVersion === schemaVersion ? stored.entries ?? {} : {};
    }).catch((): Record<string, Entry> => ({})).then((entries) => this.entries = entries);
  }

  async summary(directory: string, quizId: string, sharedCode: string): Promise<BuiltQuizSummary> {
    const entries = await this.load();
    const fingerprint = await this.fingerprint(directory, sharedCode);
    const cached = entries[directory];
    if (cached?.fingerprint === fingerprint) return cached;
    const built = await buildQuizContent(directory, quizId, this.webpImages);
    const entry: Entry = {
      fingerprint, contentHash: built.contentHash, earlierHashes: built.earlierHashes, contentBytes: built.content.byteLength,
      questionCount: built.questionCount, reviewedCount: built.reviewedCount, missingAssets: built.missingAssets,
    };
    entries[directory] = entry;
    this.dirty = true;
    return entry;
  }

  async save() {
    if (!this.dirty || !this.entries) return;
    this.dirty = false;
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    await fs.writeFile(this.file, JSON.stringify({ schemaVersion, entries: this.entries }), "utf8");
  }

  private async fingerprint(directory: string, sharedCode: string) {
    const digest = createHash("sha256");
    // Assets of the parent topics count too, because a quiz may use them.
    const folders = ["questions", "assets", "../assets", "../../assets"].map((folder) => path.join(directory, folder));
    digest.update(`sharedCode:${createHash("sha256").update(sharedCode).digest("hex")}\n`);
    for (const folder of folders) {
      const names = (await fs.readdir(folder).catch(() => [] as string[])).sort();
      const allStats = await Promise.all(names.map((name) => fs.stat(path.join(folder, name)).catch(() => null)));
      for (const [index, name] of names.entries()) {
        const stats = allStats[index];
        if (stats?.isFile()) digest.update(`${folder}/${name}:${stats.size}:${stats.mtimeMs}\n`);
      }
    }
    return digest.digest("hex");
  }
}
