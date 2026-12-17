import { useEffect, useMemo, useState, type FormEvent } from "react";
import { FileText, Folder } from "lucide-react";
import type { AppSettings, BackgroundJobsSnapshot } from "../../../shared/domain/models";
import { aiCliProviderLabels, isAiCliProviderPreference, type AiCliProviderPreference } from "../../../shared/domain/ai-cli-provider";
import type { ArchiveImportPaper } from "../domain/source-pdf-browser";
import { archiveLevelTitle, kangarooLevels, type KangarooLevel } from "../domain/source-pdf-sync";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

type ImportRow = { path: string; name: string; kind: "folder" | "file"; papers: readonly ArchiveImportPaper[] };

const levelLabels: Record<KangarooLevel, string> = {
  "pre-ecolier": "Pré-Écolier",
  ecolier: "Écolier",
  benjamin: "Benjamin",
  cadet: "Cadet",
  junior: "Junior",
  student: "Student",
};
const levelLabel = (level: string | undefined) => !level ? "—" : (levelLabels as Record<string, string>)[level] ?? archiveLevelTitle(level);

function paperRows(papers: readonly ArchiveImportPaper[], parent = ""): ui.TreeDataRow<ImportRow>[] {
  const folders = new Map<string, ArchiveImportPaper[]>();
  const files: ui.TreeDataRow<ImportRow>[] = [];
  for (const paper of papers) {
    const remainder = parent ? paper.path.slice(parent.length + 1) : paper.path;
    const slash = remainder.indexOf("/");
    if (slash < 0) {
      files.push({ row: { path: paper.path, name: remainder, kind: "file", papers: [paper] } });
      continue;
    }
    const folder = remainder.slice(0, slash);
    const group = folders.get(folder) ?? [];
    group.push(paper);
    folders.set(folder, group);
  }
  return [
    ...Array.from(folders, ([name, group]) => {
      const path = parent ? `${parent}/${name}` : name;
      return { row: { path, name, kind: "folder" as const, papers: group }, children: paperRows(group, path) };
    }),
    ...files,
  ];
}

function folderKeys(rows: readonly ui.TreeDataRow<ImportRow>[]): string[] {
  return rows.flatMap(({ row, children }) => children ? [row.path, ...folderKeys(children)] : []);
}

export function ArchiveImportDialog({ locale, initialFolder = "", initialFiles, onClose, onStarted }: {
  locale: AppSettings["locale"];
  initialFolder?: string;
  /** Exact PDFs (relative to sources/) to select instead of everything in initialFolder. */
  initialFiles?: readonly string[];
  onClose(): void;
  onStarted(snapshot: BackgroundJobsSnapshot): void;
}) {
  const copy = (locale === "vi" ? vi : en).sourcePdfs;
  const [papers, setPapers] = useState<ArchiveImportPaper[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [levels, setLevels] = useState<string[]>([]);
  const [filename, setFilename] = useState("");
  const [provider, setProvider] = useState<AiCliProviderPreference>("auto");
  const [dynamic, setDynamic] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([window.getgo.listArchiveImportPapers(), window.getgo.getSettings()]).then(([entries, settings]) => {
      if (!active) return;
      setPapers(entries);
      setSelected(new Set(entries.filter(paper => initialFiles ? initialFiles.includes(paper.path)
        : !initialFolder || paper.path.startsWith(`${initialFolder}/`)).map(paper => paper.path)));
      if (isAiCliProviderPreference(settings.aiCliProvider)) setProvider(settings.aiCliProvider);
    }).catch(cause => { if (active) setError(`${copy.loadFailed} ${cause instanceof Error ? cause.message : String(cause)}`); });
    return () => { active = false; };
    // initialFiles is read once, when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [copy.loadFailed, initialFolder]);

  const query = filename.trim().toLowerCase();
  const filtering = levels.length > 0 || query.length > 0;
  const matching = useMemo(() => (papers ?? []).filter(paper =>
    (!levels.length || levels.includes(paper.level ?? "")) && paper.path.split("/").at(-1)?.toLowerCase().includes(query),
  ), [papers, levels, query]);
  const rows = useMemo(() => paperRows(matching), [matching]);
  const chosen = matching.filter(paper => selected.has(paper.path));

  const toggle = (entries: readonly ArchiveImportPaper[], checked: boolean) => setSelected(current => {
    const next = new Set(current);
    for (const paper of entries) {
      if (checked) next.add(paper.path);
      else next.delete(paper.path);
    }
    return next;
  });

  const fields: ui.FormSchema[] = [
    { type: "multi-select", name: "levels", label: copy.levelFilter, placeholder: copy.allLevels, disabled: busy || !papers?.length,
      options: [...new Set([...kangarooLevels, ...(papers ?? []).map(paper => paper.level ?? "")])].filter(level => level && (papers ?? []).some(paper => paper.level === level))
        .map(level => ({ value: level, label: levelLabel(level) })) },
    { type: "search", name: "filename", label: copy.filenameFilter, placeholder: copy.filenamePlaceholder, disabled: busy || !papers?.length },
    {
      type: "custom", name: "papers", label: copy.papersLabel, helper: copy.papersHelper,
      render: () => papers === null
        ? error ? null : <div className="source-pdf-import-loading" role="status"><span className="mini-spinner" aria-hidden="true" />{copy.loading}</div>
        : !papers.length ? <ui.EmptyState scope="section" title={copy.noSources} description={copy.missingDescription} />
        : <div className="source-pdf-import-folders">
          <div className="source-pdf-import-toolbar">
            <span role="status">{copy.selectedCount.replace("{count}", String(chosen.length)).replace("{total}", String(matching.length))}</span>
            <ui.Button variant="text" disabled={busy || chosen.length === matching.length} onClick={() => toggle(matching, true)}>{copy.selectAll}</ui.Button>
            <ui.Button variant="text" disabled={busy || !chosen.length} onClick={() => toggle(matching, false)}>{copy.selectNone}</ui.Button>
          </div>
          {rows.length ? <ui.TreeDataTable key={filtering ? `${levels.join(",")}:${query}` : "all"}
            ariaLabel={copy.papersLabel} rows={rows} rowKey={row => row.path}
            defaultExpandedKeys={filtering ? folderKeys(rows) : folderKeys(rows).filter(path =>
              !path.includes("/") || path === initialFolder || initialFolder.startsWith(`${path}/`)
              || initialFiles?.some(file => file.startsWith(`${path}/`)))}
            renderIdentity={(row, _depth, toggleButton) => {
              const count = row.papers.filter(paper => selected.has(paper.path)).length;
              const Icon = row.kind === "folder" ? Folder : FileText;
              return <span className="source-pdf-tree-identity">
                {toggleButton}
                <ui.Checkbox checked={count === row.papers.length} indeterminate={count > 0 && count < row.papers.length}
                  disabled={busy} ariaLabel={copy.selectFolder.replace("{folder}", row.path)}
                  onCheckedChange={checked => toggle(row.papers, checked)} />
                <Icon aria-hidden="true" />
                <span className="source-pdf-tree-name">{row.name}</span>
              </span>;
            }}
            columns={[
              { key: "name", title: copy.name, render: row => row.name },
              { key: "details", title: copy.details, width: 130, align: "right", render: row => row.kind === "folder"
                ? copy.pdfCount.replace("{count}", String(row.papers.length)) : `${row.papers[0].contest.toUpperCase()} · ${levelLabel(row.papers[0].level)}` },
            ]} /> : <ui.EmptyState scope="section" title={copy.noMatches} />}
        </div>,
    },
    { type: "select", name: "dynamic", label: copy.dynamicLabel, helper: copy.dynamicHelp, disabled: busy, presentation: "segmented",
      options: [{ value: "off", label: copy.dynamicOff }, { value: "on", label: copy.dynamicOn }] },
    { type: "select", name: "aiProvider", label: copy.providerLabel, disabled: busy, presentation: "dropdown",
      options: [
        { value: "auto", label: copy.auto },
        { value: "codex", label: aiCliProviderLabels.codex },
        { value: "claude-code", label: aiCliProviderLabels["claude-code"] },
      ] },
  ];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !chosen.length) return;
    setBusy(true);
    setError(null);
    try {
      onStarted(await window.getgo.startArchiveV3Import({ includeFiles: chosen.map(paper => paper.path), aiProvider: provider, dynamic }));
    } catch (cause) {
      setError(`${copy.startFailed} ${cause instanceof Error ? cause.message : String(cause)}`.trim());
      setBusy(false);
    }
  };

  return <ui.DialogFrame presentation="modal" title={copy.importTitle} submitLabel={copy.start} cancelLabel={copy.cancel}
    processingLabel={copy.starting} busy={busy} error={error} submitDisabled={!chosen.length}
    onClose={onClose} onSubmit={submit}>
    <div onKeyDown={event => {
      if (event.key === "Enter" && event.target instanceof HTMLInputElement && event.target.type === "search") {
        event.preventDefault();
      }
    }}>
      <ui.Form fields={fields} values={{ levels, filename, aiProvider: provider, dynamic: dynamic ? "on" : "off" }} errors={{}}
        onChange={(name, value) => {
          if (name === "levels" && Array.isArray(value)) setLevels(value);
          if (name === "filename" && typeof value === "string") setFilename(value);
          if (name === "aiProvider" && isAiCliProviderPreference(value)) setProvider(value);
          if (name === "dynamic") setDynamic(value === "on");
        }} />
    </div>
  </ui.DialogFrame>;
}
