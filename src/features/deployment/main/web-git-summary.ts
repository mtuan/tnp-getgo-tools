import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { AiCliProviderPreference } from "../../../shared/domain/ai-cli-provider.js";
import { runCliJsonTask } from "../../ai/main/cli-json-task.js";
import type { WebGitChangeSummary, WebGitChangedFile } from "../domain/web-git.js";
import type { gitIn } from "./git-tracked-state.js";

const perFileLimit = 8_000;
const totalLimit = 80_000;

const schema = {
  type: "object",
  additionalProperties: false,
  required: ["message", "files"],
  properties: {
    message: { type: "string", description: "Commit message: one short imperative line, at most 72 characters." },
    files: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["path", "what", "why"],
        properties: {
          path: { type: "string" },
          what: { type: "string", description: "What changed, one short sentence." },
          why: { type: "string", description: "Why it changed, one short sentence; say it is unclear when the diff does not show it." },
        },
      },
    },
  },
};

/** The diff of one changed file against HEAD, trimmed so a lockfile or generated file cannot crowd out the rest. */
async function fileDiff(git: ReturnType<typeof gitIn>, repository: string, change: WebGitChangedFile) {
  let diff: string;
  if (change.code === "??") {
    const content = await fs.readFile(path.join(repository, change.path)).catch(() => null);
    diff = !content ? "(unreadable new file)" : content.includes(0) ? `(new binary file, ${content.length} bytes)` : `(new file)\n${content.toString("utf8")}`;
  } else {
    diff = (await git(["diff", "HEAD", "--no-color", "--no-ext-diff", "--", change.path]).catch(() => ({ stdout: "" }))).stdout || "(no text diff)";
  }
  return diff.length > perFileLimit ? `${diff.slice(0, perFileLimit)}\n… (${diff.length - perFileLimit} more characters cut)` : diff;
}

interface SavedSummaries {
  /** File summaries by a hash of the file's path and diff. */
  files: Record<string, { what: string; why: string; savedAt: string }>;
  /** Commit messages by a hash of all the file hashes. */
  messages: Record<string, string>;
}

const maxSavedFiles = 500;

interface SummaryEntry { change: WebGitChangedFile; key: string; section: string }

export interface PreparedSummary {
  /** Saved summaries of the files that have one, and the saved message for exactly these changes, if any. */
  summary: WebGitChangeSummary;
  /** Files that still need an AI summary. */
  pending: string[];
  /** Nothing left for the AI to do. */
  complete: boolean;
  entries: SummaryEntry[];
  messageKey: string;
  repository: string;
}
const hash = (text: string) => createHash("sha256").update(text).digest("hex");

/**
 * Summarizes the uncommitted changes of the Web checkout with the person's AI provider. Summaries are saved on
 * disk per file diff, so only files whose diff changed since the last summary are sent to the AI again.
 */
export class WebGitSummarizer {
  private saved: Promise<SavedSummaries> | null = null;

  constructor(private readonly preference: () => Promise<AiCliProviderPreference>, private readonly storeFile?: string) {}

  private load(): Promise<SavedSummaries> {
    return this.saved ??= (this.storeFile ? fs.readFile(this.storeFile, "utf8").then((text) => JSON.parse(text) as SavedSummaries) : Promise.reject(new Error("no store")))
      .then((value): SavedSummaries => ({ files: value.files ?? {}, messages: value.messages ?? {} }), (): SavedSummaries => ({ files: {}, messages: {} }));
  }

  private async persist(store: SavedSummaries) {
    const entries = Object.entries(store.files).sort((left, right) => right[1].savedAt.localeCompare(left[1].savedAt)).slice(0, maxSavedFiles);
    store.files = Object.fromEntries(entries);
    const messages = Object.entries(store.messages);
    store.messages = Object.fromEntries(messages.slice(-maxSavedFiles));
    if (!this.storeFile) return;
    await fs.mkdir(path.dirname(this.storeFile), { recursive: true });
    await fs.writeFile(this.storeFile, JSON.stringify(store, null, 1));
  }

  /** Diffs every change and looks up saved summaries. Fast: it never calls the AI. */
  async prepare(git: ReturnType<typeof gitIn>, repository: string, changes: readonly WebGitChangedFile[]): Promise<PreparedSummary> {
    const store = await this.load();
    let total = 0;
    const entries: SummaryEntry[] = [];
    for (const change of changes) {
      const diff = total < totalLimit ? await fileDiff(git, repository, change) : "(diff left out: too many changes)";
      total += diff.length;
      const section = `<file path="${change.path}" status="${change.code.trim() || "M"}">\n${diff}\n</file>`;
      entries.push({ change, key: hash(section), section });
    }
    const messageKey = hash(entries.map((entry) => entry.key).join("\n"));
    const files = entries.flatMap((entry) => store.files[entry.key] ? [{ path: entry.change.path, what: store.files[entry.key].what, why: store.files[entry.key].why }] : []);
    const pending = entries.filter((entry) => !store.files[entry.key]).map((entry) => entry.change.path);
    const message = store.messages[messageKey];
    return {
      summary: { files, message: message ?? "" },
      pending,
      complete: !changes.length || (!pending.length && message !== undefined),
      entries,
      messageKey,
      repository,
    };
  }

  /** Asks the AI about the files without a saved summary (and for the commit message), then saves the answers. */
  async generate(prepared: PreparedSummary, onCancel: (cancel: () => void) => void): Promise<WebGitChangeSummary> {
    const store = await this.load();
    const known = (entry: SummaryEntry) => store.files[entry.key];
    const fresh = prepared.entries.filter((entry) => !known(entry));
    const done = prepared.entries.filter(known);
    const task = runCliJsonTask({
      cwd: prepared.repository,
      preference: this.preference,
      schema,
      prompt: [
        "You are summarizing uncommitted changes in the GetGo Web repository (this working directory) before the developer commits them.",
        fresh.length ? "For every file in <new-changes>, say briefly what changed and why. Read nearby code only when the diff alone does not explain the purpose. Do not edit files or run commands." : "Every file is already summarized; return an empty files list.",
        "Then write one commit message for all files together (new and already summarized): short, clear, imperative, at most 72 characters, no trailing period.",
        "Return one entry per file in <new-changes>, with the path exactly as given.",
        ...(done.length ? ["", "<already-summarized>", ...done.map((entry) => `${entry.change.path}: ${known(entry)!.what} (${known(entry)!.why})`), "</already-summarized>"] : []),
        "",
        "<new-changes>",
        ...fresh.map((entry) => entry.section),
        "</new-changes>",
      ].join("\n"),
    });
    onCancel(task.cancel);
    const { output, provider } = await task.result;
    const value = output as { message?: unknown; files?: unknown };
    const savedAt = new Date().toISOString();
    for (const file of Array.isArray(value.files) ? value.files as Array<Record<string, unknown>> : []) {
      const entry = fresh.find((candidate) => candidate.change.path === file?.path);
      if (entry && typeof file.what === "string" && typeof file.why === "string") store.files[entry.key] = { what: file.what, why: file.why, savedAt };
    }
    const message = typeof value.message === "string" ? value.message.trim() : "";
    store.messages[prepared.messageKey] = message;
    await this.persist(store).catch((cause) => console.error("Could not save Web git summaries", cause));
    return {
      files: prepared.entries.filter(known).map((entry) => ({ path: entry.change.path, what: known(entry)!.what, why: known(entry)!.why })),
      message,
      provider,
    };
  }
}
