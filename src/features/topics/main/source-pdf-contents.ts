import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { summarizePage } from "../domain/source-pdf-exams.js";
import { cachedPdfContents, pdfContentsCachePath, readPdfContentsCache } from "../repository/source-pdf-contents-cache.js";
import { findPython } from "./pdf-source-extraction.js";
import { tesseractExecutable } from "../../image-pdf/main/image-pdf-service.js";

const execFileAsync = promisify(execFile);

/**
 * Reads a source PDF's pages with PyMuPDF; a page with no text layer (a scan) is read with Tesseract, when it is
 * installed, from the top of the page where the exam heading is. Prints {pageCount, ocr, pages: [{page, text}]}.
 */
const script = String.raw`
import json, os, subprocess, sys, tempfile, fitz
pdf, tesseract = sys.argv[1], sys.argv[2]
doc = fitz.open(pdf)
pages, ocr = [], False
def read_scan(page):
    pix = page.get_pixmap(dpi=200, clip=fitz.Rect(0, 0, page.rect.width, page.rect.height * 0.45))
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
    text = page.get_text("text")
    if len(text.strip()) < 20:
        scanned = read_scan(page)
        if scanned.strip():
            text, ocr = scanned, True
    pages.append({"page": index + 1, "text": text[:4000]})
print(json.dumps({"pageCount": doc.page_count, "ocr": ocr, "pages": pages}, ensure_ascii=False))
`;

/** Reads the PDFs not read yet (or changed since), keeps their page summaries in the local cache, and returns how many were read. */
export async function readPdfContents(root: string, files: string[]): Promise<number> {
  const cache = await readPdfContentsCache(root);
  const known = await cachedPdfContents(root, files);
  const python = await findPython();
  const tesseract = await tesseractExecutable();
  let read = 0;
  for (const file of files) {
    if (known.has(file) || !file.toLowerCase().endsWith(".pdf") || file.split("/").includes("..")) continue;
    const absolute = path.join(root, "sources", ...file.split("/"));
    const stat = await fs.stat(absolute).catch(() => null);
    if (!stat?.isFile()) continue;
    try {
      const { stdout } = await execFileAsync(python, ["-I", "-c", script, absolute, tesseract], { timeout: 5 * 60_000, maxBuffer: 64 * 1024 * 1024 });
      const parsed = JSON.parse(stdout) as { pageCount: number; ocr: boolean; pages: Array<{ page: number; text: string }> };
      cache[file] = {
        size: stat.size, mtimeMs: stat.mtimeMs, pageCount: parsed.pageCount, ...(parsed.ocr ? { ocr: true } : {}),
        pages: parsed.pages.map(page => summarizePage(page.page, page.text)),
      };
      read += 1;
    } catch { /* A damaged or encrypted PDF stays unread; its name still tells what it can. */ }
  }
  await fs.mkdir(path.dirname(pdfContentsCachePath(root)), { recursive: true });
  // The saved scan pages folder is local only.
  await fs.writeFile(path.join(path.dirname(pdfContentsCachePath(root)), ".gitignore"), "*\n", "utf8");
  const temporary = `${pdfContentsCachePath(root)}.${process.pid}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(cache), "utf8");
  await fs.rename(temporary, pdfContentsCachePath(root));
  return read;
}
