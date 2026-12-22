import { useEffect, useState } from "react";
import * as ui from "../../../shared/ui";
import type en from "../../../shared/localization/en.json";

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
  if (!pdf) return <ui.EmptyState scope="section" title={missing} />;
  if (error) return <ui.EmptyState scope="section" title={copy.previewFailed} description={error} />;
  if (!url) return <ui.PageLoading label={copy.previewLoading} />;
  // Fit to the panel's width, at the row's quiz. The built-in viewer ignores a change of #page alone, so another quiz
  // of the same PDF opens the viewer again (from the bytes already read).
  const src = `${url}#${page ? `page=${page}&` : ""}view=FitH`;
  return <iframe key={src} src={src} title={title} />;
}
