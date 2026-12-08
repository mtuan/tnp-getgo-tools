import { promises as fs } from "node:fs";
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { createPdfPageSubset } from "../src/features/ai/main/pdf-page-subset.js";

const toolsRoot = path.resolve(import.meta.dirname, "..");
const quizzesRoot = path.resolve(toolsRoot, "../tnp-getgo-quizzes");
const familyRoot = path.join(quizzesRoot, "content-v3/IKMC");
const exec = promisify(execFile);
const canonicalDirectory = path.join(familyRoot, "source-bundles/2007-en");
const originalQuiz = path.join(familyRoot, "ikmc-main-benjamin/quizzes/quiz-2007-en");
const definitions = [
  ["ikmc-main-pre-ecolier/quizzes/quiz-2007-nipper-en", [1, 2, 3, 4]],
  ["ikmc-main-ecolier/quizzes/quiz-2007-minor-en", [5, 6, 7, 8]],
  ["ikmc-main-benjamin/quizzes/quiz-2007-en", [9, 10, 11, 12]],
  ["ikmc-main-cadet/quizzes/quiz-2007-cadet-en", [13, 14, 15, 16]],
  ["ikmc-main-junior/quizzes/quiz-2007-junior-en", [17, 18, 19, 20]],
  ["ikmc-main-student/quizzes/quiz-2007-student-en", [21, 22, 23, 24]],
] as const;

const read = async (file: string) => JSON.parse(await fs.readFile(file, "utf8"));
const write = (file: string, value: unknown) => fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`);
const exists = (file: string) => fs.access(file).then(() => true, () => false);

async function extract(source: string, destination: string) {
  const candidates = process.platform === "win32" ? ["python", "py", "python3"]
    : ["python3", "/opt/homebrew/Caskroom/miniconda/base/bin/python3", "python"];
  let python: string | undefined;
  for (const candidate of candidates) {
    try { await exec(candidate, ["-c", "import fitz; import PIL"], { timeout: 10_000 }); python = candidate; break; }
    catch { /* Try the next configured Python binary. */ }
  }
  if (!python) throw new Error("PDF extraction requires Python with PyMuPDF installed.");
  await exec(python, [path.join(quizzesRoot, "tools/pdf-source-extractor/extract.py"), source, destination], {
    timeout: 5 * 60_000, maxBuffer: 20 * 1024 * 1024,
  });
}

function remappedId(id: string, pageMap: Map<number, number>) {
  const match = /^p(\d+)(-.+)$/.exec(id);
  if (!match) return id;
  const page = pageMap.get(Number(match[1]));
  if (!page) throw new Error(`Source element ${id} is outside the selected pages.`);
  return `p${page}${match[2]}`;
}

async function migrateQuiz(relative: string, pages: readonly number[], sourcePdf: string, sourceSha256: string) {
  const quiz = path.join(familyRoot, relative);
  if (!await exists(path.join(quiz, "quiz.json"))) return false;
  const existingBundle = await read(path.join(quiz, "source-bundle.json")).catch(() => null);
  if (JSON.stringify(existingBundle?.originalPages) === JSON.stringify(pages)) return false;
  const temporary = path.join(path.dirname(quiz), `.${path.basename(quiz)}-section-source-${process.pid}`);
  await fs.rm(temporary, { recursive: true, force: true });
  await fs.mkdir(temporary, { recursive: true });
  try {
    const subset = path.join(temporary, "source.pdf");
    const extraction = path.join(temporary, "source-extract");
    await createPdfPageSubset(sourcePdf, subset, [...pages]);
    await extract(subset, extraction);
    const document = await read(path.join(extraction, "document.json"));
    const oldDocument = await read(path.join(quiz, "source-extract/document.json"));
    const oldElements = new Map(oldDocument.pages.flatMap((page: any) => page.elements).map((element: any) => [element.id, element]));
    const elements = new Map(document.pages.flatMap((page: any) => page.elements).map((element: any) => [element.id, element]));
    const allElements = [...elements.values()] as any[];
    const pageMap = new Map(pages.map((page, index) => [page, index + 1]));
    const questionsDirectory = path.join(quiz, "questions");
    const questionFiles = (await fs.readdir(questionsDirectory)).filter(file => /^q.+\.json$/.test(file));
    const updates: Array<{ file: string; question: any }> = [];
    const mappings: Array<{ questionId: string; elementIds: string[]; rawText?: string }> = [];
    for (const file of questionFiles) {
      const question = await read(path.join(questionsDirectory, file));
      if (!question.sourceContent?.elements?.length) throw new Error(`${relative}/${file} has no source elements.`);
      const remapped = await Promise.all(question.sourceContent.elements.map(async (element: any) => {
        const id = remappedId(String(element.id), pageMap);
        const targetPage = pageMap.get(Number(element.page));
        const bbox = Array.isArray(element.bbox) ? element.bbox : [];
        const candidates = allElements.filter(candidate => candidate.page === targetPage
          && candidate.type === element.type && (candidate.text ?? "") === (element.text ?? "")
          && bbox.length === (candidate.bbox?.length ?? 0)
          && bbox.every((value: number, index: number) => Math.abs(value - candidate.bbox[index]) < 0.02));
        let replacement = elements.get(id) ?? (candidates.length === 1 ? candidates[0] : undefined);
        if (!replacement) {
          const original = oldElements.get(String(element.id)) as any;
          if (!original?.asset || !targetPage) throw new Error(`${relative}/${file}: could not remap ${element.id} to ${id}.`);
          const oldPageToken = `page-${String(element.page).padStart(3, "0")}`;
          const newPageToken = `page-${String(targetPage).padStart(3, "0")}`;
          replacement = {
            ...original, id, page: targetPage,
            asset: String(original.asset).replace(oldPageToken, newPageToken),
            ...(Array.isArray(original.derivedFrom)
              ? { derivedFrom: original.derivedFrom.map((sourceId: string) => remappedId(sourceId, pageMap)) } : {}),
          };
          const assetDestination = path.join(extraction, replacement.asset);
          await fs.mkdir(path.dirname(assetDestination), { recursive: true });
          await fs.copyFile(path.join(quiz, "source-extract", original.asset), assetDestination);
          document.pages.find((page: any) => page.number === targetPage).elements.push(replacement);
          elements.set(id, replacement);
          allElements.push(replacement);
        }
        if (!replacement) throw new Error(`${relative}/${file}: could not remap ${element.id} to ${id}.`);
        if (replacement.type !== element.type || (replacement.text ?? "") !== (element.text ?? ""))
          throw new Error(`${relative}/${file}: remapped source element ${id} does not match.`);
        return replacement.asset ? { ...replacement, asset: `source-extract/${replacement.asset}` } : replacement;
      }));
      question.sourceContent = {
        ...question.sourceContent,
        pages: [...new Set(remapped.map((element: any) => element.page))],
        elements: remapped,
      };
      updates.push({ file: path.join(questionsDirectory, file), question });
      mappings.push({ questionId: String(question.id), elementIds: remapped.map((element: any) => element.id), rawText: question.sourceContent.rawText });
    }
    await write(path.join(extraction, "document.json"), document);
    await write(path.join(extraction, "question-map.json"), { schemaVersion: 1, questions: mappings });
    await write(path.join(temporary, "source-bundle.json"), {
      schemaVersion: 1,
      canonicalSource: "content-v3/IKMC/source-bundles/2007-en/source.pdf",
      originalFileName: path.basename(sourcePdf), originalSha256: sourceSha256,
      originalPages: pages,
      pageMap: pages.map((originalPage, index) => ({ page: index + 1, originalPage })),
    });
    const oldPdf = path.join(quiz, "source.pdf");
    const oldExtraction = path.join(quiz, "source-extract");
    await fs.rename(oldPdf, path.join(temporary, "old-source.pdf"));
    await fs.rename(oldExtraction, path.join(temporary, "old-source-extract"));
    try {
      await fs.rename(subset, oldPdf);
      await fs.rename(extraction, oldExtraction);
      await fs.copyFile(path.join(temporary, "source-bundle.json"), path.join(quiz, "source-bundle.json"));
      for (const update of updates) await write(update.file, update.question);
    } catch (error) {
      await fs.rm(oldPdf, { force: true });
      await fs.rm(oldExtraction, { recursive: true, force: true });
      await fs.rename(path.join(temporary, "old-source.pdf"), oldPdf);
      await fs.rename(path.join(temporary, "old-source-extract"), oldExtraction);
      throw error;
    }
    return true;
  } finally {
    await fs.rm(temporary, { recursive: true, force: true });
  }
}

await fs.mkdir(canonicalDirectory, { recursive: true });
if (!await exists(path.join(canonicalDirectory, "source.pdf"))) {
  await fs.copyFile(path.join(originalQuiz, "source.pdf"), path.join(canonicalDirectory, "source.pdf"));
  await fs.cp(path.join(originalQuiz, "source-extract"), path.join(canonicalDirectory, "source-extract"), { recursive: true });
}
const canonicalDocument = await read(path.join(canonicalDirectory, "source-extract/document.json"));
const sourceSha256 = String(canonicalDocument.source?.sha256 ?? "");
if (!/^[a-f0-9]{64}$/.test(sourceSha256)) throw new Error("Canonical source hash is unavailable.");
for (const [relative, pages] of definitions) {
  if (await migrateQuiz(relative, pages, path.join(canonicalDirectory, "source.pdf"), sourceSha256))
    process.stdout.write(`Migrated ${relative} (${pages.join(", ")})\n`);
}
