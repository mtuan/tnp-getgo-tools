import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { createPdfPageSubset } from "../../ai/main/pdf-page-subset.js";

type Json = Record<string, any>;
const readJson = async (file: string) => JSON.parse(await fs.readFile(file, "utf8")) as Json;
const writeJson = (file: string, value: unknown) => fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`);
const exists = (file: string) => fs.access(file).then(() => true, () => false);
const pad = (page: number) => String(page).padStart(3, "0");

/**
 * Rewrites source references from original PDF pages to subset pages: `page`/`pages`/`number` values,
 * element IDs (`p7-text-3`), and extracted asset paths (`assets/page-007-…`).
 */
function remapper(pageMap: Map<number, number>) {
  const page = (value: unknown) => typeof value === "number" && pageMap.has(value) ? pageMap.get(value)! : value;
  const id = (value: unknown) => typeof value === "string"
    ? value.replace(/^p(\d+)-/, (match, old) => pageMap.has(Number(old)) ? `p${pageMap.get(Number(old))}-` : match) : value;
  const asset = (value: string) => value.replace(/(assets\/page-)(\d{3})-/g, (match, prefix, old) =>
    pageMap.has(Number(old)) ? `${prefix}${pad(pageMap.get(Number(old))!)}-` : match);
  const walk = (value: unknown, key?: string): unknown => {
    if (Array.isArray(value)) {
      if (key === "pages") return value.map(page);
      if (key === "derivedFrom" || key === "elementIds") return value.map(id);
      return value.map(item => walk(item));
    }
    if (value && typeof value === "object")
      return Object.fromEntries(Object.entries(value).map(([name, item]) =>
        [name, name === "page" || name === "number" ? page(item) : name === "id" ? id(item) : walk(item, name)]));
    return typeof value === "string" ? asset(value) : value;
  };
  return walk;
}

/**
 * Cuts a quiz's source.pdf down to `originalPages` (in that order) and renumbers its source extraction and
 * question source references to match, so the quiz's PDF holds exactly its own pages.
 */
export async function subsetQuizSource(directory: string, originalPages: number[]) {
  const pages = [...new Set(originalPages)].sort((a, b) => a - b);
  const sourcePdf = path.join(directory, "source.pdf");
  if (!pages.length || !await exists(sourcePdf)) return;
  const originalBytes = await fs.readFile(sourcePdf);
  const originalSha256 = createHash("sha256").update(originalBytes).digest("hex");
  await createPdfPageSubset(sourcePdf, sourcePdf, pages);
  const subsetSha256 = createHash("sha256").update(await fs.readFile(sourcePdf)).digest("hex");
  const pageMap = new Map(pages.map((original, index) => [original, index + 1]));
  const remap = remapper(pageMap);
  const extract = path.join(directory, "source-extract");

  const documentPath = path.join(extract, "document.json");
  if (await exists(documentPath)) {
    const document = await readJson(documentPath);
    const drawingsPath = path.join(extract, "drawings.json.gz");
    const drawings = await exists(drawingsPath) ? JSON.parse(gunzipSync(await fs.readFile(drawingsPath)).toString("utf8")) as Json : null;
    const rawIndex = new Map<number, number>();
    if (drawings && Array.isArray(drawings.drawings)) {
      const kept: Json[] = [];
      drawings.drawings.forEach((drawing: Json, index: number) => {
        if (!pageMap.has(drawing.page)) return;
        rawIndex.set(index, kept.length);
        kept.push(remap(drawing) as Json);
      });
      await fs.writeFile(drawingsPath, gzipSync(JSON.stringify({ ...drawings, drawings: kept })));
    }
    const keptPages = (document.pages as Json[]).filter(item => pageMap.has(item.number))
      .sort((left, right) => pageMap.get(left.number)! - pageMap.get(right.number)!)
      .map(item => remap({ ...item, elements: (item.elements ?? []).map((element: Json) =>
        typeof element.rawIndex === "number" && rawIndex.has(element.rawIndex) ? { ...element, rawIndex: rawIndex.get(element.rawIndex) } : element) }) as Json);
    const counts: Record<string, number> = {};
    for (const item of keptPages) for (const element of item.elements ?? []) counts[element.type] = (counts[element.type] ?? 0) + 1;
    await writeJson(documentPath, {
      ...document,
      source: { ...document.source, sha256: subsetSha256 },
      summary: { ...document.summary, pages: keptPages.length, ...Object.fromEntries(Object.keys(document.summary ?? {})
        .filter(key => key !== "pages").map(key => [key, counts[key] ?? 0])) },
      pages: keptPages,
    });
    const assets = path.join(extract, "assets");
    const files = (await fs.readdir(assets).catch(() => [] as string[])).sort()
      .flatMap(file => { const match = /^page-(\d{3})-/.exec(file); return match ? [{ file, old: Number(match[1]) }] : []; });
    // Drop other pages first, then rename in ascending order: new numbers never exceed old ones, so nothing collides.
    for (const { file, old } of files) if (!pageMap.has(old)) await fs.rm(path.join(assets, file), { force: true });
    for (const { file, old } of files) if (pageMap.has(old) && pageMap.get(old) !== old)
      await fs.rename(path.join(assets, file), path.join(assets, file.replace(/^page-\d{3}-/, `page-${pad(pageMap.get(old)!)}-`)));
  }
  const mapPath = path.join(extract, "question-map.json");
  if (await exists(mapPath)) await writeJson(mapPath, remap(await readJson(mapPath)));
  const questions = path.join(directory, "questions");
  for (const file of (await fs.readdir(questions).catch(() => [] as string[])).filter(name => name.endsWith(".json"))) {
    const question = await readJson(path.join(questions, file));
    if (question.sourceContent) await writeJson(path.join(questions, file), { ...question, sourceContent: remap(question.sourceContent) });
  }
  const bundlePath = path.join(directory, "source-bundle.json");
  const previous = await readJson(bundlePath).catch(() => null);
  // Pages of the PDF this quiz was imported from (an earlier bundle's original pages when there was one).
  const earlier = Array.isArray(previous?.originalPages) ? previous.originalPages as number[] : undefined;
  const original = pages.map(page => earlier?.[page - 1] ?? page);
  await writeJson(bundlePath, {
    schemaVersion: 1,
    originalFileName: previous?.originalFileName ?? "source.pdf",
    originalSha256: previous?.originalSha256 ?? originalSha256,
    originalPages: original,
    pageMap: original.map((originalPage, index) => ({ page: index + 1, originalPage })),
  });
}
