import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Folder } from "lucide-react";
import type { AppSettings, BackgroundJobsSnapshot } from "../../../shared/domain/models";
import { aiCliProviderLabels, isAiCliProviderPreference, type AiCliProviderPreference } from "../../../shared/domain/ai-cli-provider";
import { collapseFolderSelection, type SourcePdfFolderNode } from "../domain/source-pdf-browser";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

const allPaths = (nodes: SourcePdfFolderNode[]): string[] => nodes.flatMap(node => [node.path, ...allPaths(node.children)]);
const leafCount = (nodes: SourcePdfFolderNode[], selected: Set<string>): number =>
  nodes.reduce((sum, node) => sum + (selected.has(node.path) ? node.fileCount : leafCount(node.children, selected)), 0);
const toRows = (nodes: SourcePdfFolderNode[]): ui.TreeDataRow<SourcePdfFolderNode>[] =>
  nodes.map(node => ({ row: node, children: node.children.length ? toRows(node.children) : undefined }));

/**
 * Chooses which sources/ folders to import into V3 and which AI provider the job uses, then queues the
 * "Import archive PDFs to V3" job. Checking a folder checks everything inside it.
 */
export function ArchiveImportDialog({ locale, initialFolder = "", onClose, onStarted }: {
  locale: AppSettings["locale"];
  /** A folder to start with selected alone, such as the one being browsed; "" selects everything. */
  initialFolder?: string;
  onClose(): void;
  onStarted(snapshot: BackgroundJobsSnapshot): void;
}) {
  const copy = (locale === "vi" ? vi : en).sourcePdfs;
  const [tree, setTree] = useState<SourcePdfFolderNode[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [provider, setProvider] = useState<AiCliProviderPreference>("auto");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([window.getgo.getSourcePdfFolderTree(), window.getgo.getSettings()]).then(([nodes, settings]) => {
      if (!active) return;
      setTree(nodes);
      const everything = allPaths(nodes);
      const start = initialFolder && everything.includes(initialFolder)
        ? everything.filter(item => item === initialFolder || item.startsWith(`${initialFolder}/`)) : everything;
      setSelected(new Set(start));
      if (isAiCliProviderPreference(settings.aiCliProvider)) setProvider(settings.aiCliProvider);
    }).catch(cause => { if (active) setError(`${copy.loadFailed} ${cause instanceof Error ? cause.message : String(cause)}`); });
    return () => { active = false; };
  }, [copy.loadFailed, initialFolder]);

  const total = useMemo(() => (tree ?? []).reduce((sum, node) => sum + node.fileCount, 0), [tree]);
  const chosen = useMemo(() => leafCount(tree ?? [], selected), [tree, selected]);
  // A folder counts as selected when it is checked itself; its checkbox shows partial when only some children are.
  const descendants = (node: SourcePdfFolderNode) => allPaths(node.children);
  const toggle = (node: SourcePdfFolderNode, checked: boolean) => setSelected(current => {
    const next = new Set(current);
    for (const item of [node.path, ...descendants(node)]) checked ? next.add(item) : next.delete(item);
    // Keep parents in step: checked when every child is, unchecked otherwise.
    const parts = node.path.split("/");
    for (let depth = parts.length - 1; depth > 0; depth -= 1) {
      const parentPath = parts.slice(0, depth).join("/");
      const parent = findNode(tree ?? [], parentPath);
      if (!parent) continue;
      if (parent.children.every(child => next.has(child.path))) next.add(parentPath); else next.delete(parentPath);
    }
    return next;
  });
  const partial = (node: SourcePdfFolderNode) => !selected.has(node.path) && descendants(node).some(item => selected.has(item));

  const providerOptions: ui.SelectOption[] = [
    { value: "auto", label: copy.auto },
    { value: "codex", label: aiCliProviderLabels.codex },
    { value: "claude-code", label: aiCliProviderLabels["claude-code"] },
  ];
  const fields: ui.FormSchema[] = [
    {
      type: "custom", name: "includeFolders", label: copy.foldersLabel, helper: copy.foldersHelper,
      render: () => tree === null
        ? <div className="source-pdf-import-loading" role="status"><span className="mini-spinner" aria-hidden="true" />{copy.loadingFolders}</div>
        : !tree.length ? <ui.EmptyState scope="section" title={copy.noSources} description={copy.missingDescription} />
        : <div className="source-pdf-import-folders">
          <div className="source-pdf-import-toolbar">
            <span>{copy.selectedCount.replace("{count}", String(chosen)).replace("{total}", String(total))}</span>
            <ui.Button variant="text" disabled={busy} onClick={() => setSelected(new Set(allPaths(tree)))}>{copy.selectAll}</ui.Button>
            <ui.Button variant="text" disabled={busy} onClick={() => setSelected(new Set())}>{copy.selectNone}</ui.Button>
          </div>
          <ui.TreeDataTable ariaLabel={copy.folderTree} rows={toRows(tree)} rowKey={node => node.path}
            defaultExpandedKeys={tree.map(node => node.path)} emptyText={copy.empty}
            renderIdentity={(node, _depth, toggleButton) => <span className="source-pdf-tree-identity">
              {toggleButton}
              <ui.Checkbox checked={selected.has(node.path)} indeterminate={partial(node)} disabled={busy}
                ariaLabel={copy.selectFolder.replace("{folder}", node.path)} onCheckedChange={checked => toggle(node, checked)} />
              <Folder aria-hidden="true" />
              <span>{node.name}</span>
            </span>}
            columns={[
              { key: "name", title: copy.name, render: node => node.name },
              { key: "count", title: copy.size, width: 110, align: "right", render: node => copy.pdfCount.replace("{count}", String(node.fileCount)) },
            ]} />
        </div>,
    },
    { type: "select", name: "aiProvider", label: copy.providerLabel, options: providerOptions, presentation: "dropdown" },
  ];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const includeFolders = collapseFolderSelection([...selected]);
    if (!includeFolders.length) { setError(copy.noFolders); return; }
    setBusy(true);
    setError(null);
    try { onStarted(await window.getgo.startArchiveV3Import({ includeFolders, aiProvider: provider })); }
    catch (cause) {
      setError(`${copy.startFailed} ${cause instanceof Error ? cause.message : String(cause)}`.trim());
      setBusy(false);
    }
  };

  return <ui.DialogFrame presentation="modal" title={copy.importTitle} submitLabel={copy.start} cancelLabel={copy.cancel}
    processingLabel={copy.starting} busy={busy} error={error} submitDisabled={!tree?.length || !selected.size}
    onClose={onClose} onSubmit={submit}>
    <ui.Form fields={fields} values={{ includeFolders: [...selected], aiProvider: provider }} errors={{}}
      onChange={(name, value) => { if (name === "aiProvider" && isAiCliProviderPreference(value)) setProvider(value); }} />
  </ui.DialogFrame>;
}

function findNode(nodes: SourcePdfFolderNode[], target: string): SourcePdfFolderNode | undefined {
  for (const node of nodes) {
    if (node.path === target) return node;
    if (target.startsWith(`${node.path}/`)) return findNode(node.children, target);
  }
  return undefined;
}
