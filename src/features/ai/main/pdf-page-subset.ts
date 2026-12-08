import { promises as fs } from "node:fs";
import path from "node:path";
import { PDFDocument } from "pdf-lib";

export async function createPdfPageSubset(source: string, destination: string, pages: number[]) {
  const input = await PDFDocument.load(await fs.readFile(source));
  const total = input.getPageCount();
  if (!pages.length || pages.some(page => page > total))
    throw new Error(`Source page selection must be between 1 and ${total}.`);
  const output = await PDFDocument.create();
  const copied = await output.copyPages(input, pages.map(page => page - 1));
  copied.forEach(page => output.addPage(page));
  const temporary = `${destination}.${process.pid}.tmp`;
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.writeFile(temporary, await output.save());
  await fs.rename(temporary, destination);
  return { pageCount: copied.length, originalPages: pages };
}
