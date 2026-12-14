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

/** A folder of sources/ with its subfolders, for choosing what to import. */
export interface SourcePdfFolderNode { path: string; name: string; fileCount: number; children: SourcePdfFolderNode[] }

export interface ArchiveImportRequest { includeFolders: string[]; aiProvider: AiCliProviderPreference }

/** Normalizes a path relative to sources/; "" is sources/ itself. Rejects absolute paths and "..". */
export function normalizeSourceRelativePath(value: unknown): string {
  if (typeof value !== "string") throw new Error("A sources folder path is required.");
  const parts = value.replace(/\\/g, "/").split("/").filter(part => part && part !== ".");
  if (value.startsWith("/") || /^[a-z]:/i.test(value) || parts.some(part => part === ".."))
    throw new Error(`Invalid sources path: ${value}`);
  return parts.join("/");
}

/** Validates an import request from the renderer. Folders are de-duplicated and sorted; at least one is required. */
export function parseArchiveImportRequest(value: unknown): ArchiveImportRequest {
  const input = (value ?? {}) as { includeFolders?: unknown; aiProvider?: unknown };
  if (!Array.isArray(input.includeFolders) || !input.includeFolders.length) throw new Error("Select at least one sources folder.");
  const includeFolders = [...new Set(input.includeFolders.map(normalizeSourceRelativePath))].sort();
  if (!isAiCliProviderPreference(input.aiProvider)) throw new Error("Choose Auto, Codex or Claude Code.");
  return { includeFolders, aiProvider: input.aiProvider };
}

/**
 * Whether a paper, given by its repository-relative file (sources/ikmc/2009/x.pdf), lies in one of the folders.
 * No folders means every paper, which keeps import jobs started before folders could be chosen working.
 */
export function paperInFolders(file: string, includeFolders: readonly string[] | undefined): boolean {
  if (!includeFolders?.length) return true;
  const relative = file.replace(/\\/g, "/").replace(/^sources\//, "");
  return includeFolders.some(folder => folder === "" || relative === folder || relative.startsWith(`${folder}/`));
}

/** Drops folders already covered by a selected parent, so "ikmc" stands for all of its years. */
export function collapseFolderSelection(folders: readonly string[]): string[] {
  const sorted = [...new Set(folders)].sort();
  return sorted.filter(folder => !sorted.some(other => other !== folder && (other === "" || folder.startsWith(`${other}/`))));
}

/** A short, stable key for a selection, used to tell import jobs with different selections apart. */
export function folderSelectionKey(request: ArchiveImportRequest): string {
  const text = `${request.aiProvider}|${request.includeFolders.join(",")}`;
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(36);
}

const providerNames: Record<AiCliProviderPreference, string> = { auto: "Auto", codex: "Codex", "claude-code": "Claude Code" };

/** "sources/ikmc/2009, sources/ikmc/2010 · Claude Code", or the whole archive for imports started before folders could be chosen. */
export function archiveImportJobDescription(context: Record<string, unknown>): string {
  const folders = Array.isArray(context.includeFolders) ? context.includeFolders.filter((item): item is string => typeof item === "string") : [];
  const scope = folders.length ? folders.map(folder => `sources/${folder}`).join(", ") : "All papers in sources/ikmc";
  const provider = isAiCliProviderPreference(context.aiProvider) ? providerNames[context.aiProvider] : null;
  return `${scope} not in V3 yet${provider ? ` · ${provider}` : ""}`;
}
