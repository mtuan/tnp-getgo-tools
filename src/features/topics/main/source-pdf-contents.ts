import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { pdfSummaryVersion, summarizePage } from "../domain/source-pdf-exams.js";
import { cachedPdfContents, pdfContentsCachePath, readPdfContentsCache } from "../repository/source-pdf-contents-cache.js";
import type { PdfReadRequest } from "../repository/contest-source-candidates-repository.js";
import { findPython } from "./pdf-source-extraction.js";
import { tesseractExecutable } from "../../image-pdf/main/image-pdf-service.js";

const execFileAsync = promisify(execFile);

/**
 * Reads a source PDF's pages with PyMuPDF; a page with no text layer (a scan) is read with Tesseract, when it is
 * installed, from the top of the page where the exam heading is. Prints {pageCount, ocr, pages: [{page, text}]}.
 */
const script = String.raw`
import json, os, subprocess, sys, tempfile, fitz
pdf, tesseract, first_pages = sys.argv[1], sys.argv[2], int(sys.argv[3])
fitz.TOOLS.mupdf_display_errors(False)
doc = fitz.open(pdf)
pages, ocr = [], False
def read_scan(page, share=0.45):
    pix = page.get_pixmap(dpi=200, clip=fitz.Rect(0, 0, page.rect.width, page.rect.height * share))
    with tempfile.TemporaryDirectory() as folder:
        image = os.path.join(folder, "page.png")
        pix.save(image)
        for languages in ("vie+eng", "eng"):
            try:
                result = subprocess.run([tesseract, image, "stdout", "-l", languages, "--psm", "6"], capture_output=True, text=True, timeout=60)
                if result.returncode == 0:
                    return result.stdout
            except Exception:
                return ""
    return ""
for index, page in enumerate(doc):
    if first_pages and index >= first_pages:
        break
    text = page.get_text("text")
    if len(text.strip()) < 20:
        scanned = read_scan(page)
        if scanned.strip():
            text, ocr = scanned, True
    # The first page's top is also read as an image: a title drawn as a picture is not in the text layer.
    banner = read_scan(page, 0.3) if index == 0 and not ocr else ""
    pages.append({"page": index + 1, "text": text[:4000], "banner": banner[:1000]})
print(json.dumps({"pageCount": doc.page_count, "ocr": ocr, "pages": pages}, ensure_ascii=False))
`;

/**
 * Reads the PDFs not read yet (or changed since, or read only in part when the whole is asked for now), keeps
 * their page summaries in the local cache, and returns how many were read. `workers` PDFs are read at a time.
 * `onFile` hears of each PDF it tries, one at a time (and may throw to stop); the cache is saved every few PDFs,
 * so a long run that stops keeps what it read.
 */
export async function readPdfContents(root: string, requests: PdfReadRequest[], onFile?: (file: string, read: boolean) => Promise<void>, workers = 1): Promise<number> {
  const cache = await readPdfContentsCache(root);
  const known = await cachedPdfContents(root, requests.map(request => request.file));
  const python = await findPython();
  const tesseract = await tesseractExecutable();
  let read = 0, unsaved = 0;
  let saving = Promise.resolve();
  const save = () => (saving = saving.then(async () => {
    await fs.mkdir(path.dirname(pdfContentsCachePath(root)), { recursive: true });
    // The saved scan pages folder is local only.
    await fs.writeFile(path.join(path.dirname(pdfContentsCachePath(root)), ".gitignore"), "*\n", "utf8");
    const temporary = `${pdfContentsCachePath(root)}.${process.pid}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(cache), "utf8");
    await fs.rename(temporary, pdfContentsCachePath(root));
    unsaved = 0;
  }));
  let reports = Promise.resolve();
  const report = (file: string, ok: boolean) => (reports = reports.then(() => onFile?.(file, ok)));
  const readOne = async ({ file, firstPages }: PdfReadRequest) => {
    const cached = known.get(file);
    if ((cached && (!cached.partial || firstPages)) || !file.toLowerCase().endsWith(".pdf") || file.split("/").includes("..")) return;
    const absolute = path.join(root, "sources", ...file.split("/"));
    const stat = await fs.stat(absolute).catch(() => null);
    if (!stat?.isFile()) return report(file, false);
    let ok = false;
    try {
      const { stdout } = await execFileAsync(python, ["-I", "-c", script, absolute, tesseract, String(firstPages ?? 0)], { timeout: 5 * 60_000, maxBuffer: 64 * 1024 * 1024 });
      const parsed = JSON.parse(stdout) as { pageCount: number; ocr: boolean; pages: Array<{ page: number; text: string; banner?: string }> };
      cache[file] = {
        version: pdfSummaryVersion, size: stat.size, mtimeMs: stat.mtimeMs, pageCount: parsed.pageCount, ...(parsed.ocr ? { ocr: true } : {}),
        ...(firstPages && parsed.pageCount > firstPages ? { partial: true } : {}),
        pages: parsed.pages.map(page => summarizePage(page.page, page.text, page.banner)),
      };
      read += 1; unsaved += 1; ok = true;
    } catch { /* A damaged or encrypted PDF stays unread; its name still tells what it can. */ }
    if (unsaved >= 20) await save();
    await report(file, ok);
  };
  try {
    let next = 0;
    await Promise.all(Array.from({ length: Math.max(1, Math.min(workers, requests.length)) }, async () => {
      while (next < requests.length) await readOne(requests[next++]);
    }));
  } finally {
    await save();
  }
  return read;
}
