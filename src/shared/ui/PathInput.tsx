import { useEffect, useState } from "react";
import { FolderOpen } from "lucide-react";
import { Button } from "./Button";
import { Input } from "./Input";

export function PathInput({ value, rootLabel, label, onNavigate }: {
  value: string; rootLabel: string; label: string; onNavigate(path: string): void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  useEffect(() => { setDraft(value); setEditing(false); }, [value]);
  if (editing) return <Input autoFocus aria-label={label} value={draft}
    leftIcon={<FolderOpen />} onChange={event => setDraft(event.target.value)}
    onBlur={() => setEditing(false)} onKeyDown={event => {
      if (event.key === "Escape") { event.preventDefault(); setEditing(false); }
      if (event.key === "Enter") {
        event.preventDefault();
        onNavigate(draft.split("/").filter(Boolean).join("/"));
        setEditing(false);
      }
    }} />;
  const parts = value.split("/").filter(Boolean);
  return <div className="ui-path-input" role="group" aria-label={label}>
    <FolderOpen aria-hidden="true" />
    <div className="ui-path-input-segments">
      <Button variant="text" onClick={() => onNavigate("")}>{rootLabel}</Button>
      {parts.map((part, index) => <span key={index}>
        <i aria-hidden="true">/</i>
        <Button variant="text" onClick={() => onNavigate(parts.slice(0, index + 1).join("/"))}>{part}</Button>
      </span>)}
    </div>
    <Button className="ui-path-input-edit" variant="text" aria-label={label} onClick={() => { setDraft(value); setEditing(true); }}>…</Button>
  </div>;
}
