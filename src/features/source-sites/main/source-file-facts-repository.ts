import { promises as fs } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { ManualFileFacts } from "../../topics/domain/contest-source-candidates.js";
import { addVocabulary, emptyVocabulary, type SourceFileVocabulary } from "../domain/source-file-vocabulary.js";

/**
 * Facts set by hand for source files (contest, year, level, round, region, type), keyed by the file's path (with an
 * exam's pages) or link. Kept with the source archive in sources/source-file-facts.json, so they are committed with
 * it and no reading of the PDFs changes them.
 */
const factsPath = (root: string) => path.join(root, "sources", "source-file-facts.json");

const text = z.string().trim().min(1).max(80);
// "" (a year 0) is a fact cleared by hand.
const cleared = z.string().trim().max(80);
export const manualFileFactsSchema = z.object({
  contest: cleared.optional(), year: z.union([z.literal(0), z.number().int().min(1950).max(2100)]).optional(), level: cleared.optional(),
  round: cleared.optional(), region: cleared.optional(), kind: z.enum(["paper", "compilation", "answers", "practice", "other"]).optional(), type: text.optional(),
}).strict();

export async function readManualFileFacts(root: string): Promise<Record<string, ManualFileFacts>> {
  const stored = await fs.readFile(factsPath(root), "utf8").then(JSON.parse).catch(() => ({})) as Record<string, unknown>;
  const facts: Record<string, ManualFileFacts> = {};
  for (const [key, value] of Object.entries(stored)) {
    const parsed = manualFileFactsSchema.safeParse(value);
    if (parsed.success) facts[key] = parsed.data;
  }
  return facts;
}

/** Saves (or with no facts, removes) one file's manual facts, keeping the others. */
export async function saveManualFileFacts(root: string, key: unknown, value: unknown): Promise<ManualFileFacts | null> {
  if (typeof key !== "string" || !key || key.length > 1000 || key.split(/[\\/]/).includes("..")) throw new Error("Invalid source file.");
  const facts = value == null ? {} : manualFileFactsSchema.parse(value);
  const all = await readManualFileFacts(root);
  if (Object.keys(facts).length) all[key] = facts; else delete all[key];
  const sorted = Object.fromEntries(Object.entries(all).sort(([a], [b]) => a.localeCompare(b)));
  await fs.mkdir(path.dirname(factsPath(root)), { recursive: true });
  const temporary = `${factsPath(root)}.${process.pid}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify(sorted, null, 2)}\n`, "utf8");
  await fs.rename(temporary, factsPath(root));
  return Object.keys(facts).length ? facts : null;
}

/** Values added by hand for the facts (contests, and each contest's grades, rounds and regions), kept with the sources. */
const vocabularyPath = (root: string) => path.join(root, "sources", "source-file-vocabulary.json");
const byContest = z.record(z.string().max(80), z.array(text));
const vocabularySchema = z.object({ contests: z.array(text), types: z.array(text).default([]), levels: byContest, rounds: byContest, regions: byContest });

export async function readSourceFileVocabulary(root: string): Promise<SourceFileVocabulary> {
  const stored = await fs.readFile(vocabularyPath(root), "utf8").then(JSON.parse).catch(() => null) as unknown;
  const parsed = vocabularySchema.safeParse(stored);
  return parsed.success ? parsed.data : emptyVocabulary();
}

/** Adds one value: a contest, or a grade, round or region of a contest. */
export async function addSourceFileVocabulary(root: string, fact: unknown, contest: unknown, value: unknown): Promise<SourceFileVocabulary> {
  const input = z.object({ fact: z.enum(["contest", "kind", "level", "round", "region"]), contest: z.string().max(80).optional(), value: text })
    .parse({ fact, contest: typeof contest === "string" ? contest : undefined, value });
  const next = addVocabulary(await readSourceFileVocabulary(root), input.fact, input.contest, input.value);
  await fs.mkdir(path.dirname(vocabularyPath(root)), { recursive: true });
  const temporary = `${vocabularyPath(root)}.${process.pid}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  await fs.rename(temporary, vocabularyPath(root));
  return next;
}
