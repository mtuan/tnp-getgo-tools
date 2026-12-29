import { promises as fs } from "node:fs";
import path from "node:path";

/** Part of every converted file's name. Raise it when the settings below change, so changed pictures get new names. */
export const webpRecipe = "w1";
/** Sharp when zoomed and in print; a phone shows at most about 1200 pixels across. */
const longestSide = 1600;
/** A picture still larger than this without any loss is a photo or a scan, not a line drawing. */
const heavyBytes = 150 * 1024;

export interface WebpImage { file: string; bytes: number }

async function loadSharp() {
  try { return (await import("sharp")).default; }
  catch (cause) { throw new Error("The picture converter (sharp) is not installed. Run npm install in tnp-getgo-tools.", { cause }); }
}

/**
 * The WebP version of a PNG, or null when it would not be smaller or the file cannot be read as a picture. Line
 * drawings and text keep every pixel (after the size limit); only heavy photo-like pictures are compressed with loss.
 */
export async function encodeWebp(png: Buffer): Promise<Buffer | null> {
  const sharp = await loadSharp();
  try {
    const picture = sharp(png).resize({ width: longestSide, height: longestSide, fit: "inside", withoutEnlargement: true });
    let webp = await picture.clone().webp({ lossless: true, effort: 4 }).toBuffer();
    if (webp.byteLength > heavyBytes) {
      const lossy = await picture.clone().webp({ quality: 90, alphaQuality: 100, smartSubsample: true, effort: 4 }).toBuffer();
      if (lossy.byteLength < webp.byteLength / 2) webp = lossy;
    }
    return webp.byteLength < png.byteLength ? webp : null;
  } catch { return null; }
}

/** Converted pictures on this computer, by the hash of the original, so each picture is converted once. */
export class WebpImages {
  private readonly converting = new Map<string, Promise<WebpImage | null>>();

  constructor(private readonly directory: string) {}

  get(png: Buffer, sha256: string): Promise<WebpImage | null> {
    const running = this.converting.get(sha256);
    if (running) return running;
    const request = this.convert(png, sha256).finally(() => this.converting.delete(sha256));
    this.converting.set(sha256, request);
    return request;
  }

  private async convert(png: Buffer, sha256: string): Promise<WebpImage | null> {
    const file = path.join(this.directory, `${sha256}-${webpRecipe}.webp`);
    const stored = await fs.stat(file).catch(() => null);
    // An empty file remembers that the original is the better one.
    if (stored) return stored.size ? { file, bytes: stored.size } : null;
    const webp = await encodeWebp(png);
    await fs.mkdir(this.directory, { recursive: true });
    // Written under another name first, so an interrupted write never leaves half a picture behind.
    const partial = `${file}.${process.pid}.tmp`;
    await fs.writeFile(partial, webp ?? Buffer.alloc(0));
    await fs.rename(partial, file);
    return webp ? { file, bytes: webp.byteLength } : null;
  }
}
