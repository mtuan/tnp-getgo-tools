import { useState } from "react";
import { StickyNote } from "lucide-react";
import * as ui from "../../../shared/ui";

export function QuestionPanelNote({ value = "", locale, onSave }: {
  value?: string; locale: "en" | "vi"; onSave(value: string): Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = locale === "vi" ? "Ghi chú" : "Note";
  return <>
    <ui.ActionMenuAction color={value ? "primary" : "neutral"} attention={Boolean(value)} icon={<StickyNote size={16} />}
      label={title} onSelect={() => { setNote(value); setError(null); setOpen(true); }} />
    {open && <ui.DialogFrame presentation="modal" title={title} busy={busy} error={error}
      submitLabel={locale === "vi" ? "Lưu" : "Save"} submitDisabled={note === value} onClose={() => setOpen(false)}
      onSubmit={async event => {
        event.preventDefault(); setBusy(true);
        try { await onSave(note); setOpen(false); }
        catch (cause) { setError(String(cause)); }
        finally { setBusy(false); }
      }}><ui.Form fields={[{ name: "note", type: "textarea", label: title, rows: 5 }]}
        values={{ note }} onChange={(_name, next) => setNote(String(next ?? ""))} /></ui.DialogFrame>}
  </>;
}
