import { promises as fs } from "node:fs";
import path from "node:path";

/**
 * Sets the country or region a Content V3 quiz is for ("KSF", "Euro"), or (null) clears it: in its icon's region when
 * it has an icon (where the quiz page shows it), else in its own `region` field. Coverage reads either.
 */
export async function saveContestQuizRegion(root: string, manifestPathValue: unknown, regionValue: unknown): Promise<void> {
  if (typeof manifestPathValue !== "string" || !path.isAbsolute(manifestPathValue) || !["manifest.json", "quiz.json"].includes(path.basename(manifestPathValue)))
    throw new Error("Invalid quiz manifest path.");
  const manifestPath = path.resolve(manifestPathValue);
  const relative = path.relative(path.join(root, "content-v3"), manifestPath);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("The quiz is outside content-v3.");
  if (regionValue !== null && (typeof regionValue !== "string" || !regionValue.trim() || regionValue.length > 60)) throw new Error("Invalid region.");
  const region = regionValue === null ? null : regionValue.trim();
  const text = await fs.readFile(manifestPath, "utf8");
  // A manifest keeps its fields under `fields`; an older quiz.json is the fields itself.
  const document = JSON.parse(text) as Record<string, unknown>;
  const fields = document.fields && typeof document.fields === "object" ? document.fields as Record<string, unknown> : document;
  const icon = fields.icon && typeof fields.icon === "object" ? fields.icon as Record<string, unknown> : undefined;
  const set = (target: Record<string, unknown>) => { if (region) target.region = region; else delete target.region; };
  if (icon) set(icon);
  if (!icon || "region" in fields) set(fields);
  const indent = /^\{\r?\n(\s+)/.exec(text)?.[1] ?? "  ";
  await fs.writeFile(manifestPath, `${JSON.stringify(document, null, indent)}\n`);
}
