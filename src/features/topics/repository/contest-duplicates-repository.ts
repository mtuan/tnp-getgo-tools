import { promises as fs } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { withDuplicate, type DuplicateMark } from "../domain/contest-coverage.js";

/**
 * Quizzes and source files marked as copies of a better one, per contest (its name in capitals): kept with the
 * sources in sources/contest-duplicates.json, so a contest with no folder yet keeps them too, and saving one does not
 * create its folder. Nothing is deleted; removing a mark undoes it.
 */
const duplicatesPath = (root: string) => path.join(root, "sources", "contest-duplicates.json");
const markSchema = z.object({ item: z.string().min(1).max(1200), keep: z.string().min(1).max(1200) });
const storeSchema = z.record(z.string().min(1).max(80), z.array(markSchema));
const contestName = (value: unknown) => z.string().trim().min(1).max(80).parse(value).toUpperCase();

export async function readContestDuplicates(root: string): Promise<Record<string, DuplicateMark[]>> {
  const stored = await fs.readFile(duplicatesPath(root), "utf8").then(JSON.parse).catch(() => ({})) as unknown;
  const parsed = storeSchema.safeParse(stored);
  return parsed.success ? parsed.data : {};
}

/** Marks `item` as a copy of `keep` in a contest, or (keep null) no longer; returns the contest's marks. */
export async function saveContestDuplicate(root: string, contest: unknown, item: unknown, keep: unknown): Promise<DuplicateMark[]> {
  const name = contestName(contest);
  const mark = markSchema.extend({ keep: markSchema.shape.keep.nullable() }).parse({ item, keep });
  const all = await readContestDuplicates(root);
  const next = withDuplicate(all[name] ?? [], mark.item, mark.keep);
  if (next.length) all[name] = next; else delete all[name];
  const sorted = Object.fromEntries(Object.entries(all).sort(([a], [b]) => a.localeCompare(b)));
  await fs.mkdir(path.dirname(duplicatesPath(root)), { recursive: true });
  const temporary = `${duplicatesPath(root)}.${process.pid}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify(sorted, null, 2)}\n`, "utf8");
  await fs.rename(temporary, duplicatesPath(root));
  return next;
}
