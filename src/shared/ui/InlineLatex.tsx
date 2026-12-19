import { useState } from "react";
import { Pencil } from "lucide-react";
import katex from "katex";
import { mathTextSourceRanges, type MathTextToken } from "@tnp/getgo-logics/quiz-builder";
import * as ui from "./index";
import { MathText } from "./MathText";
import { normalizeInlineFractionStyle } from "./mathFit";
import en from "../localization/en.json";
import vi from "../localization/vi.json";

const asMath = (value: MathTextToken) => `#math:${JSON.stringify(value)}#`;

export function InlineLatex({ markdown, locale, onSave }: {
  markdown: string;
  locale: "en" | "vi";
  onSave(markdown: string): void;
}) {
  const token = mathTextSourceRanges(markdown)[0]?.value;
  const copy = (locale === "vi" ? vi : en).inlineLatexEditor;
  const [source, setSource] = useState<string | null>(null);
  if (!token) return <MathText value={markdown} />;
  const preview = source === null ? token : { ...token, latex: source.trim() };
  let valid = Boolean(preview.latex);
  if (source !== null && valid) {
    try {
      katex.renderToString(normalizeInlineFractionStyle(preview.latex, preview.inline), {
        displayMode: !preview.inline, throwOnError: true, strict: "warn",
      });
    } catch {
      valid = false;
    }
  }
  return <span className="question-preview-inline-latex" data-display={!token.inline || undefined}>
    <MathText value={markdown} />
    <ui.TableActionButton variant="icon" color="neutral" className="question-preview-inline-latex-action question-preview-image-menu"
      tabIndex={-1} icon={<Pencil />} aria-label={copy.edit} title={copy.edit} onClick={() => setSource(token.latex)} />
    {source !== null && <ui.DialogFrame presentation="modal" title={copy.edit} busy={false}
      error={!valid && source.trim() ? copy.invalid : null} submitLabel={copy.apply} cancelLabel={copy.cancel}
      submitDisabled={!valid} onClose={() => setSource(null)} onSubmit={event => {
        event.preventDefault();
        event.stopPropagation();
        if (!valid) return;
        if (preview.latex !== token.latex) onSave(asMath(preview));
        setSource(null);
      }}>
      <ui.Form fields={[{ type: "textarea", name: "latex", label: copy.source, autoCompact: false, rows: 4 }]}
        values={{ latex: source }} autoFocus onChange={(_name, value) => setSource(String(value ?? ""))} />
      {valid && <section className="question-preview-latex-modal-preview" aria-label={copy.preview}>
        <MathText value={asMath(preview)} />
      </section>}
    </ui.DialogFrame>}
  </span>;
}
