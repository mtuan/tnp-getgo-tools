import { inlineImageAssetReferences } from "../../../shared/domain/inline-image-asset.js"
import { promises as fs } from "node:fs"
import path from "node:path"
import { nativeImage } from "electron"
import { imageAssetReference, formatImageAssetReference, parseImageAssetReference } from "../../../shared/domain/image-asset-reference.js"
import { readSourceAssetRegistry } from "./source-asset-registry.js"

const referencePattern = /asset:[^'"`\s,\)\]\}]+/gi

async function dimensions(filePath: string): Promise<{ width: number; height: number } | null> {
  if (!await fs.stat(filePath).then(value => value.isFile()).catch(() => false)) return null
  const size = nativeImage.createFromPath(filePath).getSize()
  return size.width > 0 && size.height > 0 ? size : null
}

export async function withQuestionAssetDimensions<T>(
  root: string,
  topicId: string,
  quizId: string,
  value: T,
): Promise<T> {
  const cache = new Map<string, Promise<string>>()
  const decorate = (reference: string): Promise<string> => {
    const parsed = parseImageAssetReference(reference)
    if (!parsed || parsed.customSize || parsed.originalSize || parsed.scale || parsed.width || parsed.height) return Promise.resolve(reference)
    const cacheKey = `${parsed.path}\u0000${parsed.label ?? ""}`
    const existing = cache.get(cacheKey)
    if (existing) return existing
    const result = (async () => {
      const candidates = [
        path.join(root, "content-v2", "topics", topicId, "quizzes", quizId, "assets", parsed.path),
        path.join(root, "content-v2", "topics", topicId, "assets", parsed.path),
      ]
      for (const candidate of candidates) {
        const size = await dimensions(candidate)
        if (size) {
          const extraction = path.join(path.dirname(path.dirname(candidate)), "source-extract")
          const registered = (await readSourceAssetRegistry(extraction)).find(item => path.basename(item.asset) === parsed.path)
          if (registered) return formatImageAssetReference({ path: parsed.path, width: registered.displayWidth, height: registered.displayHeight, label: parsed.label, customSize: true })
          const document = await fs.readFile(path.join(extraction, "document.json"), "utf8").then(JSON.parse).catch(() => null)
          const element = document?.pages?.flatMap((page: { elements: Array<{ asset?: string; bbox?: number[] }> }) => page.elements)
            .find((item: { asset?: string }) => item.asset && path.basename(item.asset) === parsed.path)
          const bounds = element?.bbox
          return bounds ? formatImageAssetReference({ path: parsed.path, width: (bounds[2] - bounds[0]) * 4 / 3,
            height: (bounds[3] - bounds[1]) * 4 / 3, customSize: true, label: parsed.label })
            : imageAssetReference(parsed.path, size.width, size.height, parsed.label)
        }
      }
      return reference
    })()
    cache.set(cacheKey, result)
    return result
  }
  const visit = async (item: unknown): Promise<unknown> => {
    if (typeof item === "string") {
      const inline = new Set(inlineImageAssetReferences(item))
      const matches = [...item.matchAll(referencePattern)].filter(match => !inline.has(match[0]))
      let next = item
      for (const match of matches) next = next.replace(match[0], await decorate(match[0]))
      return next
    }
    if (Array.isArray(item)) return Promise.all(item.map(visit))
    if (!item || typeof item !== "object") return item
    return Object.fromEntries(await Promise.all(Object.entries(item).map(async ([key, child]) => [key, await visit(child)])))
  }
  return await visit(value) as T
}
