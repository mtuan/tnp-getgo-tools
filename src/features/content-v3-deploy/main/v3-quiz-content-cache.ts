import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { buildQuizContent, type BuiltQuizSummary } from "./v3-local-catalog.js";

type Entry = BuiltQuizSummary & { fingerprint: string };

/**
 * Remembers each quiz's player-content hash by a fingerprint of its files (names, sizes, modified times), so the
 * Dev and Prod pages only rebuild the quizzes that changed instead of reading thousands of question files.
 */
export class QuizContentCache {
  private entries: Record<string, Entry> | null = null;
  private dirty = false;

  constructor(private readonly file: string) {}

  private async load() {
    if (this.entries) return this.entries;
    // Entries from an older schema lack fields (the review count, question marks), so they are rebuilt.
    this.entries = await fs.readFile(this.file, "utf8").then((text) => {
      const stored = JSON.parse(text) as { schemaVersion?: number; entries?: Record<string, Entry> };
      return stored.schemaVersion === 3 ? stored.entries ?? {} : {};
    }, () => ({}));
    return this.entries;
  }

  async summary(directory: string, quizId: string): Promise<BuiltQuizSummary> {
    const entries = await this.load();
    const fingerprint = await this.fingerprint(directory);
    const cached = entries[directory];
    if (cached?.fingerprint === fingerprint) return cached;
    const built = await buildQuizContent(directory, quizId);
    const entry: Entry = {
      fingerprint, contentHash: built.contentHash, contentBytes: built.content.byteLength,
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
    await fs.writeFile(this.file, JSON.stringify({ schemaVersion: 3, entries: this.entries }), "utf8");
  }

  private async fingerprint(directory: string) {
    const digest = createHash("sha256");
    // Assets of the parent topics count too, because a quiz may use them.
    const folders = ["questions", "assets", "../assets", "../../assets"].map((folder) => path.join(directory, folder));
    for (const file of ["manifest.json", "quiz.json"]) {
      const stats = await fs.stat(path.join(directory, file)).catch(() => null);
      if (stats) digest.update(`${file}:${stats.size}:${stats.mtimeMs}\n`);
    }
    for (const folder of folders) {
      const names = (await fs.readdir(folder).catch(() => [] as string[])).sort();
      for (const name of names) {
        const stats = await fs.stat(path.join(folder, name)).catch(() => null);
        if (stats?.isFile()) digest.update(`${folder}/${name}:${stats.size}:${stats.mtimeMs}\n`);
      }
    }
    return digest.digest("hex");
  }
}
