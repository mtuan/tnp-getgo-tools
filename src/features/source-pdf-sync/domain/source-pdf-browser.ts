import { isAiCliProviderPreference, type AiCliProviderPreference } from "../../../shared/domain/ai-cli-provider.js";


/** One row of a folder under the quiz repository's sources/ folder. */
export interface SourcePdfEntry {
  kind: "folder" | "file";
  name: string;
  /** Path relative to sources/, with forward slashes. */
  path: string;
  bytes?: number;
  /** PDFs anywhere inside a folder. */
  fileCount?: number;
  year?: number;
  level?: string;
  site?: string;
}

export interface SourcePdfFolderListing { path: string; entries: SourcePdfEntry[] }

/** An importable paper from a contest archive index (sources/<contest>/index.json), relative to sources/. */
export interface ArchiveImportPaper { path: string; contest: string; level?: string }

/**
 * `aiProvider`: only when the person picked one for this import; without it the job follows Settings > AI provider.
 * `dynamic`: also generate and validate Dynamic code after the Static import. Off unless asked: a Static import
 * (EN/VI text, choices, answer, EN/VI explanations) takes about a third of the time.
 */
export type ArchiveImportRequest = { aiProvider?: AiCliProviderPreference; dynamic: boolean } & (
  { includeFiles: string[]; includeFolders?: never } | { includeFolders: string[]; includeFiles?: never }
);

/** Normalizes a path relative to sources/; "" is sources/ itself. Rejects absolute paths and "..". */
export function normalizeSourceRelativePath(value: unknown): string {
  if (typeof value !== "string") throw new Error("A sources folder path is required.");
  const parts = value.replace(/\\/g, "/").split("/").filter(part => part && part !== ".");
  if (value.startsWith("/") || /^[a-z]:/i.test(value) || parts.some(part => part === ".."))
    throw new Error(`Invalid sources path: ${value}`);
  return parts.join("/");
}

/** Validates and canonicalizes an import scope received from the renderer. */
export function parseArchiveImportRequest(value: unknown): ArchiveImportRequest {
  const input = (value ?? {}) as { includeFiles?: unknown; includeFolders?: unknown; aiProvider?: unknown; dynamic?: unknown };
  if (input.aiProvider !== undefined && !isAiCliProviderPreference(input.aiProvider)) throw new Error("Choose Auto, Codex or Claude Code.");
  const provider = input.aiProvider === undefined ? {} : { aiProvider: input.aiProvider };
  const dynamic = input.dynamic === true;
  if (input.includeFiles !== undefined) {
    if (input.includeFolders !== undefined || !Array.isArray(input.includeFiles) || !input.includeFiles.length)
      throw new Error("Select at least one source PDF.");
    const includeFiles = [...new Set(input.includeFiles.map(normalizeSourceRelativePath))].sort();
    if (includeFiles.some(file => !file.toLowerCase().endsWith(".pdf"))) throw new Error("Select only source PDFs.");
    return { includeFiles, ...provider, dynamic };
  }
  if (!Array.isArray(input.includeFolders) || !input.includeFolders.length) throw new Error("Select at least one sources folder.");
  const includeFolders = [...new Set(input.includeFolders.map(normalizeSourceRelativePath))].sort();
  return { includeFolders, ...provider, dynamic };
}

export function archiveImportMatcher(context: Record<string, unknown>): (file: string) => boolean {
  if (context.includeFiles !== undefined) {
    const files = new Set(Array.isArray(context.includeFiles) ? context.includeFiles.map(normalizeSourceRelativePath) : []);
    return file => files.has(sourceRelativeFile(file));
  }
  const folders = Array.isArray(context.includeFolders) ? context.includeFolders.map(normalizeSourceRelativePath) : undefined;
  return file => paperInFolders(file, folders);
}

function sourceRelativeFile(file: string): string {
  return file.replace(/\\/g, "/").replace(/^sources\//, "");
}

/**
 * Whether a paper, given by its repository-relative file (sources/ikmc/2009/x.pdf), lies in one of the folders.
 * No folders means every paper, which keeps import jobs started before folders could be chosen working.
 */
export function paperInFolders(file: string, includeFolders: readonly string[] | undefined): boolean {
  if (!includeFolders?.length) return true;
  const relative = sourceRelativeFile(file);
  return includeFolders.some(folder => folder === "" || relative === folder || relative.startsWith(`${folder}/`));
}

/** Drops folders already covered by a selected parent, so "ikmc" stands for all of its years. */
export function collapseFolderSelection(folders: readonly string[]): string[] {
  const sorted = [...new Set(folders)].sort();
  return sorted.filter(folder => !sorted.some(other => other !== folder && (other === "" || folder.startsWith(`${other}/`))));
}

/** A short, stable key for a selection, used to tell import jobs with different selections apart. */
export function folderSelectionKey(request: ArchiveImportRequest): string {
  const scope = request.includeFiles ? `files|${JSON.stringify(request.includeFiles)}` : request.includeFolders.join(",");
  const text = `${request.aiProvider ?? "settings"}|${request.dynamic ? "" : "static|"}${scope}`;
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(36);
}

const providerNames: Record<AiCliProviderPreference, string> = { auto: "Auto", codex: "Codex", "claude-code": "Claude Code" };

/** "sources/ikmc/2009, sources/ikmc/2010 · Claude Code", or the whole archive for imports started before folders could be chosen. */
export function archiveImportJobDescription(context: Record<string, unknown>): string {
  const folders = Array.isArray(context.includeFolders) ? context.includeFolders.filter((item): item is string => typeof item === "string") : [];
  const files = Array.isArray(context.includeFiles) ? context.includeFiles : undefined;
  const scope = files ? `${files.length} selected source ${files.length === 1 ? "PDF" : "PDFs"}`
    : folders.length ? folders.map(folder => `sources/${folder}`).join(", ") : "All papers in sources";
  const provider = isAiCliProviderPreference(context.aiProvider) ? providerNames[context.aiProvider] : null;
  return `${scope} not in V3 yet${archiveImportWithDynamic(context) ? "" : " · Static only"}${provider ? ` · ${provider}` : ""}`;
}

/** Whether an archive import job generates Dynamic code. Jobs queued before the option existed always did. */
export const archiveImportWithDynamic = (context: Record<string, unknown>) => context.dynamic !== false;
