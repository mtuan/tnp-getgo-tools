import { promises as fs } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { withDistinct, withDuplicate, type ContestMarks } from "../domain/contest-coverage.js";

/**
 * Per contest (its name in capitals): quizzes and source files marked as copies of a better one, and pairs checked
 * to be different papers. Kept with the sources in sources/contest-duplicates.json, so a contest with no folder yet
 * keeps them too, and saving one does not create its folder. Nothing is deleted; removing a mark undoes it.
 */
const duplicatesPath = (root: string) => path.join(root, "sources", "contest-duplicates.json");
const key = z.string().min(1).max(1200);
const markSchema = z.object({ item: key, keep: key });
const distinctSchema = z.object({ distinct: z.tuple([key, key]) });
const storeSchema = z.record(z.string().min(1).max(80), z.array(z.union([markSchema, distinctSchema])));
const contestName = (value: unknown) => z.string().trim().min(1).max(80).parse(value).toUpperCase();

export async function readContestDuplicates(root: string): Promise<Record<string, ContestMarks>> {
  const stored = await fs.readFile(duplicatesPath(root), "utf8").then(JSON.parse).catch(() => ({})) as unknown;
  const parsed = storeSchema.safeParse(stored);
  if (!parsed.success) return {};
  return Object.fromEntries(Object.entries(parsed.data).map(([contest, entries]) => [contest, {
    duplicates: entries.flatMap(entry => "item" in entry ? [entry] : []),
    distinct: entries.flatMap(entry => "distinct" in entry ? [entry.distinct] : []),
  }]));
}

async function saveMarks(root: string, contest: unknown, change: (marks: ContestMarks) => ContestMarks): Promise<ContestMarks> {
  const name = contestName(contest);
  const all = await readContestDuplicates(root);
  const next = change(all[name] ?? { duplicates: [], distinct: [] });
  const stored = Object.fromEntries([...Object.entries({ ...all, [name]: next })]
    .map(([contestKey, marks]) => [contestKey, [...marks.duplicates, ...marks.distinct.map(pair => ({ distinct: pair }))]] as const)
    .filter(([, entries]) => entries.length).sort(([a], [b]) => a.localeCompare(b)));
  await fs.mkdir(path.dirname(duplicatesPath(root)), { recursive: true });
  const temporary = `${duplicatesPath(root)}.${process.pid}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify(stored, null, 2)}\n`, "utf8");
  await fs.rename(temporary, duplicatesPath(root));
  return next;
}

/** Marks `item` as a copy of `keep` in a contest, or (keep null) no longer; returns the contest's marks. */
export async function saveContestDuplicate(root: string, contest: unknown, item: unknown, keep: unknown): Promise<ContestMarks> {
  const mark = z.object({ item: key, keep: key.nullable() }).parse({ item, keep });
  return saveMarks(root, contest, marks => ({ ...marks, duplicates: withDuplicate(marks.duplicates, mark.item, mark.keep) }));
}

/** Marks two quizzes or copies as different papers (both kept), or (distinct false) no longer; returns the contest's marks. */
export async function saveContestDistinct(root: string, contest: unknown, a: unknown, b: unknown, distinct: unknown): Promise<ContestMarks> {
  const pair = z.object({ a: key, b: key, distinct: z.boolean() }).parse({ a, b, distinct });
  return saveMarks(root, contest, marks => ({ ...marks, distinct: withDistinct(marks.distinct, pair.a, pair.b, pair.distinct) }));
}
