export interface PdfQuizCreateInput {
  sourcePdfPath: string;
  sourcePages?: number[];
  sourceBundleSha256?: string;
  quizId: string;
  title: string;
  description: string;
  year: string;
  grade: string;
  round: string;
  supportedLanguages: Array<"en" | "vi">;
}

const idPattern = /^[a-z][a-z0-9_-]*$/;

export function isPdfQuizCreateRoute(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^\/v2\/topics\/content-v3\/(.+)\/quizzes\/([a-z][a-z0-9_-]*)$/.exec(value);
  if (!match) return false;
  const topicPath = match[1];
  return topicPath.split("/").every(segment => {
    if (!segment || segment === "." || segment === "..") return false;
    try { return Boolean(decodeURIComponent(segment)); }
    catch { return false; }
  });
}

function requiredText(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label} is required.`);
  return value.trim();
}

export function parsePdfQuizCreateInput(value: unknown): PdfQuizCreateInput {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Quiz information is required.");
  const input = value as Record<string, unknown>;
  const sourcePdfPath = requiredText(input.sourcePdfPath, "Source PDF");
  const stem = sourcePdfPath.split(/[\\/]/).at(-1)?.replace(/\.pdf$/i, "") ?? "quiz";
  const inferredTitle = stem.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim() || "Imported quiz";
  const inferredId = stem.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const quizId = typeof input.quizId === "string" && input.quizId.trim()
    ? input.quizId.trim()
    : /^[a-z]/.test(inferredId) ? inferredId : `quiz-${inferredId || "imported"}`;
  if (!/^(?:\/|[a-z]:[\\/])/i.test(sourcePdfPath) || !sourcePdfPath.toLowerCase().endsWith(".pdf"))
    throw new Error("Select a valid PDF file.");
  if (!idPattern.test(quizId))
    throw new Error("Quiz ID must use lowercase letters, numbers, hyphens, or underscores.");
  const selectedLanguages = Array.isArray(input.supportedLanguages)
    ? [...new Set(input.supportedLanguages.filter((item): item is "en" | "vi" => item === "en" || item === "vi"))]
    : [];
  const supportedLanguages: Array<"en" | "vi"> = selectedLanguages.length ? selectedLanguages : ["en", "vi"];
  const sourcePages = Array.isArray(input.sourcePages)
    ? [...new Set(input.sourcePages.filter((page): page is number => Number.isInteger(page) && page > 0))].sort((a, b) => a - b)
    : [];
  if (Array.isArray(input.sourcePages) && sourcePages.length !== input.sourcePages.length)
    throw new Error("Source pages must be unique positive integers.");
  return {
    sourcePdfPath,
    ...(sourcePages.length ? { sourcePages } : {}),
    ...(typeof input.sourceBundleSha256 === "string" && /^[a-f0-9]{64}$/i.test(input.sourceBundleSha256)
      ? { sourceBundleSha256: input.sourceBundleSha256.toLowerCase() } : {}),
    quizId,
    title: typeof input.title === "string" && input.title.trim() ? input.title.trim() : inferredTitle,
    description: typeof input.description === "string" ? input.description.trim() : "",
    year: typeof input.year === "string" && input.year.trim() ? input.year.trim() : stem.match(/(?:19|20)\d{2}/)?.[0] ?? String(new Date().getFullYear()),
    grade: typeof input.grade === "string" ? input.grade.trim() : "",
    round: typeof input.round === "string" && input.round.trim() ? input.round.trim() : "main",
    supportedLanguages,
  };
}
