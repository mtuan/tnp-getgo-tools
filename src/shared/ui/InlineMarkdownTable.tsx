import { useState, type ReactNode } from "react";
import { Pencil } from "lucide-react";
import * as ui from "./index";
import { MathText } from "./MathText";
import { parseEditableMarkdownTable } from "./markdown-table-editor-model";
import { MarkdownTableDialog } from "./MarkdownTableDialog";
import en from "../localization/en.json";
import vi from "../localization/vi.json";

type Props = {
  markdown: string;
  locale: "en" | "vi";
  renderAssetImage?: (reference: string, alt: string) => ReactNode;
  onSave(markdown: string): void;
  onDelete?(): void;
};

export function InlineMarkdownTable({ markdown, locale, renderAssetImage, onSave, onDelete }: Props) {
  const copy = (locale === "vi" ? vi : en).markdownTableEditor;
  const [open, setOpen] = useState(false);
  return <div className="question-preview-inline-table">
    <ui.TableActionButton variant="icon" color="neutral" className="question-preview-inline-table-action question-preview-image-menu"
      tabIndex={-1} icon={<Pencil />} aria-label={copy.edit} title={copy.edit} onClick={() => setOpen(true)} />
    <MathText value={markdown} markdown renderAssetImage={renderAssetImage} />
    {open && <MarkdownTableDialog copy={copy} initial={parseEditableMarkdownTable(markdown)} renderAssetImage={renderAssetImage}
      onClose={() => setOpen(false)} onSave={value => { onSave(value); setOpen(false); }}
      onDelete={onDelete && (() => { setOpen(false); onDelete(); })} />}
  </div>;
}

