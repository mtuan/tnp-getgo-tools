import type { ReactNode } from "react";
import { X } from "lucide-react";
import type { AppSettings } from "../../../shared/domain/models";
import type { SourceSiteFile } from "../domain/source-sites";
import * as ui from "../../../shared/ui";
import { SourcePdfPreview } from "./SourcePdfPreview";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

/** The files table's right side: the selected file's PDF, with its actions. */
export function SourceFilePanel({ locale, file, actions, onClose }: {
  locale: AppSettings["locale"];
  file: SourceSiteFile;
  /** The file's own actions (convert, open its link, PDF or quizzes), which the table hides beside the panel. */
  actions?: ReactNode;
  onClose(): void;
}) {
  const copy = (locale === "vi" ? vi : en).sourceSites;
  return <aside className="source-file-panel" aria-label={copy.previewPanel}>
    <header>
      <div className="source-file-panel-title">
        <strong title={file.path || file.url}>{file.path ? file.name : file.label || file.url}</strong>
        {(file.heading || file.pages) && <span>{[file.heading, file.pages && copy.pages.replace("{from}", String(file.pages[0])).replace("{to}", String(file.pages[1]))].filter(Boolean).join(" · ")}</span>}
      </div>
      <div className="source-file-panel-actions">
        {actions}
        <ui.Button variant="icon" icon={<X />} aria-label={copy.closePreview} title={copy.closePreview} onClick={onClose} />
      </div>
    </header>
    <div className="source-file-panel-pdf"><SourcePdfPreview pdf={file.path && file.extension === "pdf" ? file.path : ""} page={file.pages?.[0]}
      title={file.name} missing={file.path ? copy.previewNotPdf : copy.previewNotDownloaded} copy={copy} /></div>
  </aside>;
}
