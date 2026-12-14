import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

export async function backupQuizNormalization(
  backupRoot: string,
  quizDirectory: string,
  files: ReadonlyMap<string, Buffer | null>,
) {
  await fs.mkdir(backupRoot, { recursive: true });
  const backupPath = await fs.mkdtemp(path.join(backupRoot, "quiz-normalization-"));
  const entries = [];
  for (const [source, bytes] of files) {
    const relativePath = path.relative(quizDirectory, source);
    if (bytes) {
      const destination = path.join(backupPath, relativePath);
      await fs.mkdir(path.dirname(destination), { recursive: true });
      await fs.writeFile(destination, bytes, { flag: "wx" });
      if (!(await fs.readFile(destination)).equals(bytes))
        throw new Error("Quiz normalization backup could not be verified.");
    }
    entries.push({ relativePath, sha256: bytes ? digest(bytes) : null });
  }
  const inventory = JSON.stringify({ quizDirectory, createdAt: new Date().toISOString(), entries }, null, 2);
  const inventoryPath = path.join(backupPath, "backup-inventory.json");
  await fs.writeFile(inventoryPath, inventory, { flag: "wx" });
  if (await fs.readFile(inventoryPath, "utf8") !== inventory)
    throw new Error("Quiz normalization backup inventory could not be verified.");
  return backupPath;
}
