import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { isContextQuestion } from "../domain/shared-context.js";

export interface QuizCounts { count: number; review: { reviewed: number; total: number } }
interface SavedCounts extends QuizCounts { stamp: string }

/** Raise this when what is counted changes, so counts saved by an older version are not used. */
const savedVersion = 1;
const parallelReads = 8;

let running = 0;
const waiting: Array<() => void> = [];

/**
 * Runs one file read, at most `parallelReads` at a time over all contests. Every page's reads share one queue, so
 * starting thousands at once would keep the other pages waiting. Never nest it: a read inside a read can wait forever.
 */
export async function limitedRead<T>(read: () => Promise<T>): Promise<T> {
  if (running >= parallelReads) await new Promise<void>(resolve => waiting.push(resolve));
  else running++;
  // A finished read hands its place to the next one waiting, so `running` only drops when none is.
  try { return await read(); } finally { const next = waiting.shift(); if (next) next(); else running--; }
}

const counts = new Map<string, SavedCounts>();
let savedFile: string | undefined;
let loading: Promise<void> | undefined;
let changed = false;

/** Keeps the counts in this file too, so the first read after a restart is fast. Without it they are kept in memory only. */
export function keepQuizCountsIn(file: string): void {
  savedFile = file;
  loading = undefined;
}

const isSavedCounts = (value: unknown): value is SavedCounts => {
  const saved = value as SavedCounts | null;
  return typeof saved?.stamp === "string" && [saved.count, saved.review?.reviewed, saved.review?.total].every(Number.isInteger);
};

function loadSaved(): Promise<void> {
  const file = savedFile;
  return loading ??= !file ? Promise.resolve() : fs.readFile(file, "utf8").then(text => {
    const saved = JSON.parse(text) as { version?: unknown; quizzes?: Record<string, unknown> };
    if (saved.version !== savedVersion) return;
    for (const [directory, value] of Object.entries(saved.quizzes ?? {})) if (!counts.has(directory) && isSavedCounts(value)) counts.set(directory, value);
  }).catch(() => undefined); // Missing or damaged: every quiz is counted again.
}

/** Writes the counts when any changed since the last save. A failed save only makes the next start slower. */
export async function saveQuizCounts(): Promise<void> {
  if (!savedFile || !changed) return;
  changed = false;
  const temporary = `${savedFile}.${process.pid}-${Math.random().toString(36).slice(2)}.tmp`;
  try {
    await fs.writeFile(temporary, JSON.stringify({ version: savedVersion, quizzes: Object.fromEntries(counts) }), "utf8");
    await fs.rename(temporary, savedFile);
  } catch (cause) {
    changed = true;
    await fs.rm(temporary, { force: true }).catch(() => undefined);
    console.warn("[GetGo Tools][Contests] Quiz counts not saved", cause);
  }
}

async function readRecord(file: string): Promise<Record<string, unknown> | undefined> {
  try { return JSON.parse(await limitedRead(() => fs.readFile(file, "utf8"))) as Record<string, unknown>; } catch { return undefined; }
}

/**
 * A quiz's questions, not counting shared contexts (passages and figures several questions use); and how many of
 * its records are reviewed in both Static and Dynamic, of how many, as the quiz list's review column counts them.
 * The files are only read again when one was added, removed or written: their names, times and sizes are compared.
 */
export async function quizCounts(quizDirectory: string): Promise<QuizCounts> {
  await loadSaved();
  const directory = path.join(quizDirectory, "questions");
  const files = (await limitedRead(() => fs.readdir(directory)).catch(() => [] as string[])).filter(name => name.endsWith(".json")).sort();
  // Stamped before reading: a file written meanwhile has an old stamp here, so the next load reads it again.
  const stamps = await Promise.all(files.map(async name => {
    const stat = await limitedRead(() => fs.stat(path.join(directory, name))).catch(() => null);
    return `${name}:${stat ? `${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}` : "missing"}`;
  }));
  const stamp = createHash("sha1").update(stamps.join("\n")).digest("hex");
  const saved = counts.get(quizDirectory);
  if (saved?.stamp === stamp) return { count: saved.count, review: saved.review };
  const read = await Promise.all(files.map(name => readRecord(path.join(directory, name))));
  const result = countRecords(read.filter((record): record is Record<string, unknown> => record?.type === "competition-question"));
  // A file that could not be read is not remembered as missing from the count.
  if (read.every(Boolean)) {
    counts.set(quizDirectory, { stamp, ...result });
    changed = true;
  }
  return result;
}

function countRecords(records: Record<string, unknown>[]): QuizCounts {
  const stages = (record: Record<string, unknown>) => (record.reviewStages && typeof record.reviewStages === "object" ? record.reviewStages : {}) as { static?: boolean; dynamic?: boolean };
  const done = (record: Record<string, unknown>) => record.status === "reviewed";
  // Questions the sync leaves out are not counted, reviewed or not.
  const counted = records.filter(record => record.syncIgnored !== true);
  const reviewedStatic = counted.filter(record => stages(record).static ?? done(record)).length;
  // A shared context passage has no dynamic version, so it counts as reviewed for Dynamic.
  const reviewedDynamic = counted.filter(record => isContextQuestion(record) || (stages(record).dynamic ?? done(record))).length;
  return { count: records.filter(record => !isContextQuestion(record)).length, review: { reviewed: Math.min(reviewedStatic, reviewedDynamic), total: counted.length } };
}
