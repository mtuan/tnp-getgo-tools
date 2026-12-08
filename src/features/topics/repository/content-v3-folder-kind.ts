import { promises as fs } from "node:fs";
import path from "node:path";
import { contentV3FolderManifestSchema } from "../domain/content-v3-folder-manifest.js";

const exists = (file: string) => fs.access(file).then(() => true, () => false);

export async function contentV3FolderKind(directory: string): Promise<"topic" | "quiz"> {
  const stats = await fs.stat(directory).catch(() => undefined);
  if (!stats?.isDirectory()) throw new Error("The selected folder no longer exists.");

  const manifestPath = path.join(directory, "manifest.json");
  if (await exists(manifestPath)) {
    const manifest = contentV3FolderManifestSchema.parse(
      JSON.parse(await fs.readFile(manifestPath, "utf8")),
    );
    return manifest.type;
  }

  if (await exists(path.join(directory, "quiz.json"))) return "quiz";
  return "topic";
}
