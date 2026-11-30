export interface ImageAssetReference {
  path: string
  width?: number
  height?: number
}

export function parseImageAssetReference(value: string): ImageAssetReference | null {
  if (!value.startsWith("asset:")) return null
  const raw = value.slice("asset:".length)
  const queryIndex = raw.indexOf("?")
  const path = queryIndex < 0 ? raw : raw.slice(0, queryIndex)
  if (!path) return null
  const query = new URLSearchParams(queryIndex < 0 ? "" : raw.slice(queryIndex + 1))
  const width = Number(query.get("width"))
  const height = Number(query.get("height"))
  return {
    path,
    ...(Number.isInteger(width) && width > 0 ? { width } : {}),
    ...(Number.isInteger(height) && height > 0 ? { height } : {}),
  }
}

export function imageAssetReference(path: string, width: number, height: number): string {
  return `asset:${path}?width=${Math.round(width)}&height=${Math.round(height)}`
}

export function imageAssetPath(value: string): string {
  return parseImageAssetReference(value)?.path ?? value.replace(/^asset:/, "")
}

const dimensionedAssetPattern = /asset:([a-z0-9_./-]+\.(?:avif|gif|jpe?g|png|svg|webp))\?width=\d+&height=\d+/gi

export function stripImageAssetDimensions(value: string): string {
  return value.replace(dimensionedAssetPattern, "asset:$1")
}

export function stripQuestionAssetDimensions<T>(value: T): T {
  if (typeof value === "string") return stripImageAssetDimensions(value) as T
  if (Array.isArray(value)) return value.map(stripQuestionAssetDimensions) as T
  if (!value || typeof value !== "object") return value
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [
    key,
    stripQuestionAssetDimensions(child),
  ])) as T
}
