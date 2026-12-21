import { localizedText, type LocalizedText } from "../../../shared/domain/localized-text.js";
export function v3TopicFolder(filePath: string) {
  return v3TopicRelativePath(filePath).split("/")[0] || "topics";
}

export function v3TopicRelativePath(filePath: string) {
  const normalized = filePath.replaceAll("\\", "/");
  const marker = "/content-v3/";
  const offset = normalized.lastIndexOf(marker);
  if (offset < 0) return "";
  return normalized.slice(offset + marker.length)
    .replace(/^topics\//, "")
    .replace(/\/(?:manifest|topic)\.json$/, "");
}

/**
 * Whether a path segment may name a Content V3 folder: letters (any script), digits, spaces and simple punctuation,
 * as in "National Round" or "SEAMO (BACKUP)"; never "." or "..", a separator, or padding spaces.
 */
export function isContentV3FolderName(segment: string): boolean {
  return /^[\p{L}\p{M}\p{N}_\-() .,&'+]+$/u.test(segment) && segment.trim() === segment && !/^\.+$/.test(segment);
}

export function v3ContentRoute(base: string, relativePath: string) {
  const suffix = relativePath.split("/").filter(Boolean).map(encodeURIComponent).join("/");
  return `${base}/${suffix}`;
}

export function v3FolderLabel(folder: string, otherLabel: string) {
  return folder === "topics" ? otherLabel : folder;
}

/**
 * Names of the Content V3 crumbs below `base` (a v2 route such as /v2/topics/content-v3): every folder by its
 * name ("Other" for the loose topics folder), and a topic's folder by the topic's title. Pages hand this to their
 * header as `crumbLabels`; the crumbs themselves come from the route.
 */
export function v3FolderCrumbLabels(
  base: string,
  topics: ReadonlyArray<{ filePath: string; title: string; localizedTitle?: LocalizedText }>,
  locale: "en" | "vi",
  otherLabel: string,
): Record<string, string> {
  const labels: Record<string, string> = {};
  for (const topic of topics) {
    const segments = v3TopicRelativePath(topic.filePath).split("/").filter(Boolean);
    segments.forEach((segment, index) => {
      labels[v3ContentRoute(base, segments.slice(0, index + 1).join("/"))] ??= v3FolderLabel(segment, otherLabel);
    });
  }
  for (const topic of topics) {
    const path = v3TopicRelativePath(topic.filePath);
    if (path) labels[v3ContentRoute(base, path)] = localizedText(topic.localizedTitle ?? topic.title, locale);
  }
  return labels;
}

/**
 * The crumb names of a page of the v2 topics workspace: Content V3 folders and topics (or the V2 dataset's
 * topics), and the open quiz when there is one.
 */
export function contentCrumbLabels({ dataset, topics, locale, otherLabel, quiz }: {
  dataset: "v2" | "v3";
  topics: ReadonlyArray<{ id: string; filePath: string; title: string; localizedTitle?: LocalizedText }>;
  locale: "en" | "vi";
  otherLabel: string;
  quiz?: { topicId: string; id: string; title: string };
}): Record<string, string> {
  const base = dataset === "v3" ? "/v2/topics/content-v3" : "/v2/topics/content";
  const topicRoute = (topic: { id: string; filePath: string }) => dataset === "v3"
    ? v3ContentRoute(base, v3TopicRelativePath(topic.filePath))
    : `${base}/${encodeURIComponent(topic.id)}`;
  const labels = dataset === "v3"
    ? v3FolderCrumbLabels(base, topics, locale, otherLabel)
    : Object.fromEntries(topics.map((topic) => [topicRoute(topic), localizedText(topic.localizedTitle ?? topic.title, locale)]));
  const owner = quiz && topics.find((topic) => topic.id === quiz.topicId);
  if (quiz && owner) labels[`${topicRoute(owner)}/quizzes/${encodeURIComponent(quiz.id)}`] = quiz.title;
  return labels;
}
