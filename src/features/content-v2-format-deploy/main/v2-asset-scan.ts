import { promises as fs } from "node:fs";
import path from "node:path";

type JsonRecord = Record<string, unknown>;

/** Keys that only Tools uses (review history), never shown to players. */
const toolsOnlyKey = /History$/;

/**
 * What V2 should upload for a quiz: its content without review history and without dynamic generator code, plus the
 * images that code can name. A template such as `asset:page-004-image-${id}.png` names every asset file it matches.
 */
export async function v2AssetScan(quizDirectory: string, topicDirectory: string, content: unknown) {
  const code: string[] = [];
  const strip = (value: unknown, key = ""): unknown => {
    if (Array.isArray(value)) return value.map((item) => strip(item));
    if (!value || typeof value !== "object") return value;
    if (key === "dynamic") { code.push(JSON.stringify(value)); return undefined; }
    return Object.fromEntries(Object.entries(value as JsonRecord).filter(([name]) => !toolsOnlyKey.test(name)).map(([name, item]) => [name, strip(item, name)]));
  };
  const visible = strip(content);
  // Image files only: an assets folder may hold sub-folders (icons/) that are not assets themselves.
  const files = (await Promise.all([quizDirectory, topicDirectory].map((directory) => fs.readdir(path.join(directory, "assets")).catch(() => [] as string[]))))
    .flat().filter((name) => /\.(avif|gif|jpe?g|png|svg|webp)$/i.test(name));
  const named = new Set<string>();
  for (const text of code) for (const match of text.matchAll(/asset:((?:[A-Za-z0-9._-]|\$\{[^}]*\})+)/g)) {
    const reference = match[1];
    if (!reference.includes("${")) { named.add(reference); continue; }
    const pattern = new RegExp(`^${reference.split(/\$\{[^}]*\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")}$`);
    for (const file of files) if (pattern.test(file)) named.add(file);
  }
  return { visible, dynamicAssets: [...named].map((name) => `asset:${name}`) };
}

