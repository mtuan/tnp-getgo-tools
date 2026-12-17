import { inlineImageAssetReferences } from "./inline-image-asset.js";
import { parseQuestionImageReference, questionImagePath } from "@tnp/getgo-logics/runtime";

export interface ImageAssetReference {
  path: string
  width?: number
  height?: number
  label?: string
  originalSize?: boolean
  customSize?: boolean
  scale?: number
}

/** Parsing is shared with the web through logics. */
export function parseImageAssetReference(value: string): ImageAssetReference | null {
  return parseQuestionImageReference(value)
}

export function formatImageAssetReference(reference: ImageAssetReference): string {
  const query = new URLSearchParams()
  if (reference.originalSize) query.set("size", "original")
  else if (reference.customSize) query.set("size", "custom")
  if (reference.scale) query.set("scale", String(reference.scale))
  if (reference.width) query.set("width", String(Math.round(reference.width)))
  if (reference.height) query.set("height", String(Math.round(reference.height)))
  if (reference.label?.trim()) query.set("label", reference.label.trim())
  const suffix = query.toString()
  return `asset:${reference.path}${suffix ? `?${suffix}` : ""}`
}

export function imageAssetReference(path: string, width: number, height: number, label?: string): string {
  return formatImageAssetReference({ path, width, height, label })
}

export function imageAssetLabel(value: string): string {
  return parseImageAssetReference(value)?.label ?? ""
}

export function withImageAssetLabel(value: string, label?: string): string {
  const parsed = parseImageAssetReference(value)
  if (!parsed) return value
  return formatImageAssetReference({ ...parsed, label: label?.trim() || undefined })
}

export const imageAssetPath = questionImagePath

const assetReferencePattern = /asset:[^'"`\s,\)\]\}]+/gi

export function stripImageAssetDimensions(value: string): string {
  const inlineAssets = new Set(inlineImageAssetReferences(value));
  return value.replace(assetReferencePattern, (candidate) => {
    if (inlineAssets.has(candidate)) return candidate;
    const parsed = parseImageAssetReference(candidate)
    return parsed && !parsed.customSize && !parsed.originalSize && !parsed.scale
      ? formatImageAssetReference({ path: parsed.path, label: parsed.label }) : candidate
  })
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
