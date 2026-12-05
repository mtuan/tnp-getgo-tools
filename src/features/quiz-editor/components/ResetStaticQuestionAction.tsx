import { useState } from "react";
import { RefreshCcw } from "lucide-react";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

export function ResetStaticQuestionAction({ locale, disabled, onReset }: {
  locale: "en" | "vi"; disabled?: boolean; onReset(): Promise<void>;
}) {
  const copy = (locale === "vi" ? vi : en).quizCompare;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return <>
    <ui.Button variant="icon" color="danger" icon={<RefreshCcw size={16} />}
      title={copy.resetStaticAction} aria-label={copy.resetStaticAction} disabled={disabled || busy}
      onClick={() => { setError(null); setOpen(true); }} />
    {open && <ui.DialogFrame presentation="modal" title={copy.resetStaticAction}
      busy={busy} error={error} cancelLabel={copy.cancelEdit} submitLabel={copy.resetStaticAction}
      submitColor="danger" onClose={() => setOpen(false)} onSubmit={async event => {
        event.preventDefault(); if (busy) return; setBusy(true);
        try { await onReset(); setOpen(false); }
        catch { setError(copy.staticSaveFailed); }
        finally { setBusy(false); }
      }}><p>{copy.resetStaticConfirmation}</p></ui.DialogFrame>}
  </>;
}
