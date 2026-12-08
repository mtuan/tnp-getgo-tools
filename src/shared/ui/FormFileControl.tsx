import { useState } from "react";
import { FileText, Upload, X } from "lucide-react";
import { Button } from "./Button";

export function FormFileControl({ value, disabled, autoFocus, emptyLabel, browseLabel, onBrowse, resolveDroppedFile, onError, onChange }: {
  value: unknown;
  disabled: boolean;
  autoFocus: boolean;
  emptyLabel: string;
  browseLabel: string;
  onBrowse(): Promise<string | null>;
  resolveDroppedFile(file: File): Promise<string> | string;
  onError?(error: unknown): void;
  onChange(value: string): void;
}) {
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const source = typeof value === "string" ? value : "";
  const select = async (action: () => Promise<string | null>) => {
    if (disabled || busy) return;
    setBusy(true);
    try { const selected = await action(); if (selected) onChange(selected); }
    catch (error) { onError?.(error); }
    finally { setBusy(false); }
  };
  const drop = async (file?: File) => {
    if (!file) return;
    await select(async () => resolveDroppedFile(file));
  };
  return <div className={`schema-file-field ${dragging ? "dragging" : ""}`} aria-disabled={disabled || undefined}>
    <button type="button" className="schema-file-drop" disabled={disabled || busy} autoFocus={autoFocus}
      onClick={() => void select(onBrowse)}
      onDragEnter={event => { event.preventDefault(); if (!disabled) setDragging(true); }}
      onDragOver={event => { event.preventDefault(); if (!disabled) event.dataTransfer.dropEffect = "copy"; }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
      onDrop={event => { event.preventDefault(); setDragging(false); if (!disabled) void drop(event.dataTransfer.files?.[0]); }}>
      {source ? <FileText /> : <Upload />}
      <span><strong>{source ? source.split(/[\\/]/).at(-1) : emptyLabel}</strong><small>{source || browseLabel}</small></span>
    </button>
    {source && <Button type="button" variant="icon" color="danger" icon={<X />} disabled={disabled || busy}
      aria-label="Remove selected file" title="Remove selected file" onClick={() => onChange("")} />}
  </div>;
}
