import { useEffect, useState } from "react";
import * as ui from "../../../shared/ui";
import type en from "../../../shared/localization/en.json";

/**
 * The last few PDFs read, as blob URLs: going back to one (or to another quiz of it) shows it without reading the
 * file again. Older ones are let go.
 */
const recent = new Map<string, Promise<string>>();
const keptPdfs = 4;
function pdfUrl(pdf: string): Promise<string> {
  const known = recent.get(pdf);
  if (known) { recent.delete(pdf); recent.set(pdf, known); return known; }
  const url = window.getgo.readSourcePdf(pdf).then(bytes => URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" })));
  url.catch(() => recent.delete(pdf));
  recent.set(pdf, url);
  for (const [old, oldUrl] of recent) {
    if (recent.size <= keptPdfs) break;
    recent.delete(old);
    void oldUrl.then(URL.revokeObjectURL, () => undefined);
  }
  return url;
}

/**
 * A stored PDF (`pdf`, relative to sources/; "" when the file is not one), read through the preload bridge into a
 * blob URL, opened at `page`. `missing`: the empty state's title when there is no PDF.
 */
export function SourcePdfPreview({ pdf, page, title, missing, copy }: {
  pdf: string; page?: number; title: string; missing: string; copy: typeof en.sourceSites;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setUrl(null);
    setError(null);
    if (!pdf) return;
    pdfUrl(pdf).then(next => { if (active) setUrl(next); },
      cause => { if (active) setError(cause instanceof Error ? cause.message : String(cause)); });
    return () => { active = false; };
  }, [pdf]);
  if (!pdf) return <ui.EmptyState scope="section" title={missing} />;
  if (error) return <ui.EmptyState scope="section" title={copy.previewFailed} description={error} />;
  if (!url) return <ui.PageLoading label={copy.previewLoading} />;
  // Fit to the panel's width, at the row's quiz. The built-in viewer ignores a change of #page alone, so another quiz
  // of the same PDF opens the viewer again (from the bytes already read).
  const src = `${url}#${page ? `page=${page}&` : ""}view=FitH`;
  return <iframe key={src} src={src} title={title} />;
}
