import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { FolderPlus } from "lucide-react";
import type { AppSettings } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

export type V3FolderEntry = { path: string; label: string; hasChildren: boolean; acceptsQuizzes: boolean };

export function V3TopicMoveDialog({ locale, currentPath, itemType = "topic", itemName, loadChildren, createFolder, onClose, onMove }: {
  locale: AppSettings["locale"];
  currentPath: string;
  itemType?: "topic" | "quiz";
  itemName?: string;
  loadChildren(path: string): Promise<V3FolderEntry[]>;
  createFolder(parentPath: string, name: string): Promise<V3FolderEntry>;
  onClose(): void;
  onMove(destinationPath: string): Promise<void>;
}) {
  const copy = (locale === "vi" ? vi : en).contentV3Folders;
  const loaderRef = useRef(loadChildren);
  const [children, setChildren] = useState<Record<string, V3FolderEntry[]>>({});
  const [loading, setLoading] = useState(true);
  const [destination, setDestination] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const currentParent = itemType === "quiz" ? currentPath : currentPath.split("/").slice(0, -1).join("/");
  const visibleChildren = (items: V3FolderEntry[]) => items.filter(item =>
    itemType === "quiz" || item.path !== currentPath && !item.path.startsWith(`${currentPath}/`));

  const load = async (folderPath: string) => {
    if (children[folderPath]) return;
    const items = visibleChildren(await loaderRef.current(folderPath));
    setChildren(current => ({ ...current, [folderPath]: items }));
  };
  useEffect(() => {
    let active = true;
    void loaderRef.current("").then(items => {
      if (!active) return;
      setChildren({ "": visibleChildren(items) });
      setLoading(false);
    }, cause => {
      if (!active) return;
      setError(cause instanceof Error ? cause.message : copy.loadFoldersFailed);
      setLoading(false);
    });
    return () => { active = false; };
  // The loader is intentionally captured for this dialog instance.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tree = useMemo<ui.TreeViewItem[]>(() => {
    const toItem = (entry: V3FolderEntry): ui.TreeViewItem => ({
      id: entry.path, label: entry.label, meta: entry.path, kind: "folder",
      hasChildren: entry.hasChildren,
      selectable: entry.path !== currentParent && (itemType === "topic" || entry.acceptsQuizzes),
      children: children[entry.path]?.map(toItem),
    });
    return [{ id: "__root__", label: copy.v3Root, meta: "content-v3", kind: "folder",
      hasChildren: true, selectable: itemType === "topic" && currentParent !== "", children: children[""]?.map(toItem) }];
  }, [children, copy.v3Root, currentParent, itemType]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!destination) return;
    setBusy(true);
    setError(null);
    try { await onMove(destination === "__root__" ? "" : destination); }
    catch (cause) { setError(cause instanceof Error ? cause.message : copy.moveFailed); setBusy(false); }
  };
  const addFolder = async (name: string) => {
    const parent = destination === "__root__" ? "" : destination ?? "";
    const created = await createFolder(parent, name);
    setChildren(current => {
      const next = { ...current, [parent]: [...(current[parent] ?? []), created]
        .sort((left, right) => left.label.localeCompare(right.label)) };
      for (const [key, entries] of Object.entries(next))
        next[key] = entries.map(entry => entry.path === parent ? { ...entry, hasChildren: true } : entry);
      return next;
    });
    setDestination(created.path);
    setCreating(false);
  };

  return <>
    <ui.DialogFrame presentation="modal" className="topic-move-dialog" title={itemType === "quiz" ? copy.moveQuiz : copy.moveTopic}
      description={(itemType === "quiz" ? copy.moveQuizDescription : copy.moveDescription)
        .replace(itemType === "quiz" ? "{quiz}" : "{topic}", itemName ?? currentPath.split("/").at(-1) ?? currentPath)}
      submitLabel={itemType === "quiz" ? copy.moveQuiz : copy.moveTopic} submitDisabled={loading || !destination} cancelLabel={copy.cancel}
      processingLabel={itemType === "quiz" ? copy.movingQuiz : copy.movingTopic} busy={busy} error={error} onClose={onClose} onSubmit={submit}
      leadingAction={<ui.Button icon={<FolderPlus />} disabled={loading || busy || !destination}
        onClick={() => setCreating(true)}>{copy.newFolder}</ui.Button>}>
      {loading ? <ui.PageLoading label={copy.loadingFolders} className="topic-move-folder-loading" /> :
        <div className="topic-move-folder-picker">
          <ui.TreeView ariaLabel={copy.moveDestination} items={tree} selectedId={destination}
            onSelect={setDestination} selectBranches defaultExpandedIds={["__root__"]}
            onExpand={id => load(id === "__root__" ? "" : id)} />
        </div>}
    </ui.DialogFrame>
    {creating && <V3FolderCreateDialog locale={locale} onClose={() => setCreating(false)} onCreate={addFolder} />}
  </>;
}

function V3FolderCreateDialog({ locale, onClose, onCreate }: {
  locale: AppSettings["locale"];
  onClose(): void;
  onCreate(name: string): Promise<void>;
}) {
  const copy = (locale === "vi" ? vi : en).contentV3Folders;
  const [values, setValues] = useState<ui.FormValues>({ name: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fields: ui.FormSchema[] = [{ type: "text", name: "name", label: copy.folderName,
    required: true, requiredMessage: copy.folderNameRequired }];
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const name = String(values.name ?? "").trim();
    if (!name) return;
    setBusy(true);
    setError(null);
    try { await onCreate(name); }
    catch (cause) { setError(cause instanceof Error ? cause.message : copy.folderCreateFailed); setBusy(false); }
  };
  return <ui.DialogFrame presentation="modal" title={copy.newFolder} submitLabel={copy.createFolder}
    cancelLabel={copy.cancel} busy={busy} error={error} submitDisabled={!String(values.name ?? "").trim()}
    onClose={onClose} onSubmit={submit}>
    <ui.Form fields={fields} values={values} onChange={(name, value) => setValues(current => ({ ...current, [name]: value }))} />
  </ui.DialogFrame>;
}
