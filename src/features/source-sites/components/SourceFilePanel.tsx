import { useEffect, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import type { AppSettings } from "../../../shared/domain/models";
import type { SourceSiteFile } from "../domain/source-sites";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

/** A stored PDF, read through the preload bridge into a blob URL, opened at the row's first page. */
function SourcePdfPreview({ file, copy }: { file: SourceSiteFile; copy: typeof en.sourceSites }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pdf = file.path && file.extension === "pdf" ? file.path : "";
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setUrl(null);
    setError(null);
    if (!pdf) return;
    window.getgo.readSourcePdf(pdf).then(bytes => {
      if (!active) return;
      const buffer = new Uint8Array(bytes.byteLength);
      buffer.set(bytes);
      objectUrl = URL.createObjectURL(new Blob([buffer.buffer], { type: "application/pdf" }));
      setUrl(objectUrl);
    }, cause => { if (active) setError(cause instanceof Error ? cause.message : String(cause)); });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [pdf]);
  if (!pdf) return <ui.EmptyState scope="section" title={file.path ? copy.previewNotPdf : copy.previewNotDownloaded} />;
  if (error) return <ui.EmptyState scope="section" title={copy.previewFailed} description={error} />;
  if (!url) return <ui.PageLoading label={copy.previewLoading} />;
  // Fit to the panel's width, at the row's quiz. The built-in viewer ignores a change of #page alone, so another quiz
  // of the same PDF opens the viewer again (from the bytes already read).
  const src = `${url}#${file.pages ? `page=${file.pages[0]}&` : ""}view=FitH`;
  return <iframe key={src} src={src} title={file.name} />;
}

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
    <div className="source-file-panel-pdf"><SourcePdfPreview file={file} copy={copy} /></div>
  </aside>;
}
