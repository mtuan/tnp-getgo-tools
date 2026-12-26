import { promises as fs } from "node:fs"
import path from "node:path"
import type { NativeImage } from "electron"

/** Below this longer side, a picture's details (clock hands, small labels) are only a few pixels wide and get misread. */
export const readableImageSide = 800
const maxScale = 6

export type ImageDecoder = {
  createFromBuffer(bytes: Buffer): Pick<NativeImage, "isEmpty" | "getSize" | "resize">
  createFromBitmap(bitmap: Buffer, size: { width: number; height: number }): Pick<NativeImage, "toPNG" | "toJPEG">
}

/** Puts a premultiplied BGRA bitmap on white. */
function onWhite(bitmap: Buffer) {
  const result = Buffer.from(bitmap)
  for (let index = 0; index < result.length; index += 4) {
    const rest = 255 - result[index + 3]
    if (!rest) continue
    for (let channel = 0; channel < 3; channel += 1) result[index + channel] = Math.min(255, result[index + channel] + rest)
    result[index + 3] = 255
  }
  return result
}

function enlarged(decoder: ImageDecoder, bytes: Buffer, jpeg: boolean) {
  const image = decoder.createFromBuffer(bytes)
  if (image.isEmpty()) return undefined
  const { width, height } = image.getSize()
  const scale = Math.min(maxScale, readableImageSide / Math.max(width, height))
  if (!(scale > 1)) return undefined
  const size = { width: Math.round(width * scale), height: Math.round(height * scale) }
  const flat = decoder.createFromBitmap(onWhite(image.resize({ ...size, quality: "best" }).toBitmap()), size)
  const output = jpeg ? flat.toJPEG(95) : flat.toPNG()
  return output.length ? output : undefined
}

/**
 * The images to send with an answer check, in the same order and under the same file names, which name the choices.
 * Small PNG and JPEG pictures are replaced by enlarged copies in `directory`; others, and any that can't be resized,
 * are sent as they are. The originals are only read.
 */
export async function readableQuestionImages(imagePaths: string[], directory: string, decoder?: ImageDecoder): Promise<string[]> {
  if (!imagePaths.some(file => /\.(?:png|jpe?g)$/i.test(file))) return imagePaths
  return Promise.all(imagePaths.map(async (file, index) => {
    const type = /\.(png|jpe?g)$/i.exec(file)?.[1].toLowerCase()
    if (!type) return file
    try {
      const images = decoder ?? (await import("electron")).nativeImage
      const copy = enlarged(images, await fs.readFile(file), type !== "png")
      if (!copy) return file
      const destination = path.join(directory, String(index), path.basename(file))
      await fs.mkdir(path.dirname(destination), { recursive: true })
      await fs.writeFile(destination, copy)
      return destination
    } catch (cause) {
      console.warn("[Check answers] An image could not be enlarged, so the original is sent.", path.basename(file), cause)
      return file
    }
  }))
}
