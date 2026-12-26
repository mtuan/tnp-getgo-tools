import { useState } from "react";
import { Pencil } from "lucide-react";
import katex from "katex";
import { mathTextSourceRanges, type MathTextToken } from "@tnp/getgo-logics/quiz-builder";
import * as ui from "./index";
import { MathText } from "./MathText";
import { normalizeInlineFractionStyle } from "./mathFit";
import en from "../localization/en.json";
import vi from "../localization/vi.json";

export const latexTokenMarkdown = (value: MathTextToken) => `#math:${JSON.stringify(value)}#`;

/** The LaTeX source dialog: edits one formula and previews it; `onApply` gets the formula's `#math:…#` markdown. */
export function LatexSourceDialog({ token, title, locale, onClose, onApply, onDelete }: {
  token: MathTextToken;
  title: string;
  locale: "en" | "vi";
  onClose(): void;
  onApply(markdown: string, changed: boolean): void;
  /** Shows Delete at the bottom left, to remove the formula from the text. */
  onDelete?(): void;
}) {
  const copy = (locale === "vi" ? vi : en).inlineLatexEditor;
  const [source, setSource] = useState(token.latex);
  const preview = { ...token, latex: source.trim() };
  let valid = Boolean(preview.latex);
  if (valid) {
    try {
      katex.renderToString(normalizeInlineFractionStyle(preview.latex, preview.inline), {
        displayMode: !preview.inline, throwOnError: true, strict: "warn",
      });
    } catch {
      valid = false;
    }
  }
  return <ui.DialogFrame presentation="modal" title={title} busy={false}
    error={!valid && source.trim() ? copy.invalid : null} submitLabel={copy.apply} cancelLabel={copy.cancel}
    submitDisabled={!valid} onClose={onClose}
    onDelete={onDelete && (async () => onDelete())} deleteLabel={copy.delete}
    deleteConfirmText={copy.deleteConfirm} deleteConfirmLabel={copy.deleteConfirmAction} onSubmit={event => {
      event.preventDefault();
      event.stopPropagation();
      if (!valid) return;
      onApply(latexTokenMarkdown(preview), preview.latex !== token.latex);
    }}>
    <ui.Form fields={[{ type: "textarea", name: "latex", label: copy.source, autoCompact: false, rows: 4 }]}
      values={{ latex: source }} autoFocus onChange={(_name, value) => setSource(String(value ?? ""))} />
    {valid && <section className="question-preview-latex-modal-preview question-surface" aria-label={copy.preview}>
      <MathText value={latexTokenMarkdown(preview)} />
    </section>}
  </ui.DialogFrame>;
}

export function InlineLatex({ markdown, locale, onSave, onDelete }: {
  markdown: string;
  locale: "en" | "vi";
  onSave(markdown: string): void;
  onDelete?(): void;
}) {
  const token = mathTextSourceRanges(markdown)[0]?.value;
  const copy = (locale === "vi" ? vi : en).inlineLatexEditor;
  const [editing, setEditing] = useState(false);
  if (!token) return <MathText value={markdown} />;
  return <span className="question-preview-inline-latex" data-display={!token.inline || undefined}>
    <MathText value={markdown} />
    <ui.TableActionButton variant="icon" color="neutral" className="question-preview-inline-latex-action question-preview-image-menu"
      tabIndex={-1} icon={<Pencil />} aria-label={copy.edit} title={copy.edit} onClick={() => setEditing(true)} />
    {editing && <LatexSourceDialog token={token} title={copy.edit} locale={locale} onClose={() => setEditing(false)}
      onApply={(next, changed) => { if (changed) onSave(next); setEditing(false); }}
      onDelete={onDelete && (() => { setEditing(false); onDelete(); })} />}
  </span>;
}
