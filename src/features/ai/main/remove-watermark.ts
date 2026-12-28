import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { ContestQuizQuestionRecord, DynamicQuestionAiJobInput, StaticQuestionAnswerResult } from "../../../shared/domain/models.js";
import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js";
import { findPython, resolveQuizSourcePdfPath } from "../../topics/main/pdf-source-extraction.js";
import { readSourceAssetRegistry, registerSourceAsset } from "../../topics/main/source-asset-registry.js";

/** What tools/pdf-source-extractor/clean_images.py reports for each saved image. */
export type CleanedImage = { status: "clean" | "in-picture" | "not-found" }
  | { status: "cleaned"; output: string; width: number; height: number; displayWidth: number; displayHeight: number };
export type CleanedImages = { removable: boolean; remaining: boolean; images: CleanedImage[] };
type SavedImage = { file: string; page?: number; bbox?: number[] };

const exec = promisify(execFile);
const imageFields = ["text_en", "text_vn", "image_datas"] as const;

/** Runs the cleaning tool of the quiz repository. No AI is involved. */
async function cleanImages(root: string, pdf: string, images: SavedImage[], folder: string): Promise<CleanedImages> {
  const running = exec(await findPython(), ["-W", "ignore", "-B", path.join(root, "tools", "pdf-source-extractor", "clean_images.py"), pdf, folder], { timeout: 120_000 });
  running.child.stdin?.end(JSON.stringify(images));
  return JSON.parse((await running).stdout.trim().split("\n").at(-1)!) as CleanedImages;
}

/** The image files of the question and its options, each once. */
export function questionImageAssets(question: ContestQuizQuestionRecord): string[] {
  const choices = (question.answer as { choices?: unknown } | undefined)?.choices;
  return [...new Set([...JSON.stringify([...imageFields.map(field => question[field]), choices]).matchAll(/asset:[^\s"'`\\)\]}]+/g)]
    .map(match => imageAssetPath(match[0]).replace(/^asset:/, "")))];
}

/** The question's images with files swapped. Only the file name in a reference changes, so size, place and wording stay. */
export function swapQuestionImages(question: ContestQuizQuestionRecord, files: ReadonlyMap<string, string>): NonNullable<StaticQuestionAnswerResult["imageRevision"]> {
  const swap = <T>(value: T): T => typeof value !== "string" ? value
    : value.replace(/asset:([^\s"'`?\\)\]}]+)/g, (reference, file: string) => files.has(file) ? `asset:${files.get(file)}` : reference) as T;
  const changed = (value: unknown) => typeof value === "string" && swap(value) !== value;
  const body = Array.isArray(question.image_datas) ? question.image_datas as string[] : [];
  const choices = (question.answer as { choices?: Record<string, unknown> } | undefined)?.choices ?? {};
  return {
    imageOnly: true,
    ...(body.some(changed) ? { body: body.map(swap) } : {}),
    choices: Object.fromEntries(Object.entries(choices).filter(([, value]) => changed(value)).map(([key, value]) => [key, swap(value as string)])),
    inlineText: { ...(changed(question.text_en) ? { en: swap(question.text_en as string) } : {}), ...(changed(question.text_vn) ? { vi: swap(question.text_vn as string) } : {}) },
  };
}

export function watermarkReply(result: CleanedImages, locale: unknown): string {
  const vi = locale === "vi";
  const count = (status: CleanedImage["status"]) => result.images.filter(image => image.status === status).length;
  const images = (number: number) => vi ? `${number} hình` : number === 1 ? "1 image" : `${number} images`;
  if (!result.removable) return result.remaining
    ? vi ? "Không xóa được dấu mờ: dấu mờ trong PDF của bộ đề này được quét hoặc vẽ liền vào trang." : "The watermark can't be removed: in this quiz's PDF it is scanned or drawn into the page."
    : vi ? "Không tìm thấy dấu mờ nào trong PDF của bộ đề này." : "No watermark was found in this quiz's PDF.";
  const [cleaned, inPicture, notFound] = [count("cleaned"), count("in-picture"), count("not-found")];
  return [
    cleaned ? vi ? `Đã xóa dấu mờ khỏi ${images(cleaned)}.` : `Removed the watermark from ${images(cleaned)}.`
      : !inPicture && !notFound ? vi ? "Không hình nào của câu hỏi có dấu mờ." : "None of the question's images show the watermark." : "",
    inPicture ? vi ? `${images(inPicture)} vẫn còn dấu mờ vì dấu mờ nằm sẵn trong chính hình đó.` : `${images(inPicture)} still ${inPicture === 1 ? "shows" : "show"} it, because the mark is part of the picture itself.` : "",
    notFound ? vi ? `${images(notFound)} có dấu mờ nhưng không khớp với vị trí nào đã lưu trong PDF. Hãy dùng /re-extract-images.` : `${images(notFound)} still ${notFound === 1 ? "shows" : "show"} it, because the place in the PDF isn't known. Use /re-extract-images instead.` : "",
    cleaned && result.remaining ? vi ? "PDF này còn một dấu mờ khác không xóa được, nên hình có thể vẫn còn dấu đó." : "This PDF also has another mark that can't be removed, so the images may still show that one." : "",
  ].filter(Boolean).join(" ");
}

/**
 * /remove-watermark: draws each image of the question again from its own spot on the PDF page, without the page watermark.
 * An image that isn't exactly that crop is left alone. The old files stay, so the change can be undone.
 */
export async function removeQuestionWatermark(root: string, input: Pick<DynamicQuestionAiJobInput, "question" | "manifestPath" | "route" | "context">): Promise<StaticQuestionAnswerResult> {
  if (!input.manifestPath) throw new Error("The question's quiz is unavailable.");
  const question = input.question as ContestQuizQuestionRecord;
  const directory = path.dirname(input.manifestPath);
  const extraction = path.join(directory, "source-extract");
  const pdf = await resolveQuizSourcePdfPath(root, input.manifestPath);
  const document = await fs.readFile(path.join(extraction, "document.json"), "utf8").then(JSON.parse).catch(() => null) as
    { pages?: Array<{ elements?: Array<{ id: string; page: number; bbox?: number[]; asset?: string }> }> } | null;
  const placed = new Map((document?.pages ?? []).flatMap(page => page.elements ?? [])
    .filter(element => element.asset && element.bbox).map(element => [path.basename(element.asset!), element]));
  const registered = new Map((await readSourceAssetRegistry(extraction).catch(() => [])).map(entry => [path.basename(entry.asset), entry]));
  const found = (await Promise.all(questionImageAssets(question).map(async asset => {
    if (path.isAbsolute(asset) || asset.split(/[\\/]/).includes("..")) return [];
    for (const folder of [directory, path.dirname(path.dirname(directory))]) {
      const file = path.join(folder, "assets", asset);
      if (/\.(png|jpe?g|webp)$/i.test(asset) && await fs.stat(file).then(stat => stat.isFile(), () => false)) return [{ asset, file }];
    }
    return [];
  }))).flat();
  const reply = (cleaned: CleanedImages | null, files = new Map<string, string>()): StaticQuestionAnswerResult => ({
    aiResponse: cleaned ? watermarkReply(cleaned, input.context.locale) : input.context.locale === "vi" ? "Câu hỏi này không có hình nào." : "This question has no images.",
    imageRevision: swapQuestionImages(question, files), correctChoice: "", correctValue: "", explanation: { en: "", vi: "" }, model: "local",
  });
  if (!found.length) return reply(null);
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-watermark-"));
  try {
    const cleaned = await cleanImages(root, pdf, found.map(({ asset, file }) => {
      const element = placed.get(path.basename(asset));
      return { file, ...(element ? { page: element.page, bbox: element.bbox } : {}) };
    }), folder);
    const files = new Map<string, string>();
    const questionId = path.basename(input.route);
    for (const [index, image] of cleaned.images.entries()) {
      if (image.status !== "cleaned") continue;
      const { asset } = found[index];
      const element = placed.get(path.basename(asset))!;
      const bytes = await fs.readFile(image.output);
      const entry = await registerSourceAsset(extraction, bytes, { page: element.page, width: image.width, height: image.height,
        displayWidth: image.displayWidth, displayHeight: image.displayHeight,
        sourceElementIds: registered.get(path.basename(asset))?.sourceElementIds ?? [element.id] }, `${questionId}-clean`);
      const name = path.basename(entry.asset);
      await fs.mkdir(path.join(directory, "assets"), { recursive: true });
      await fs.writeFile(path.join(directory, "assets", name), bytes);
      files.set(asset, name);
    }
    return reply(cleaned, files);
  } finally {
    await fs.rm(folder, { recursive: true, force: true });
  }
}
