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

export function v3ContentRoute(base: string, relativePath: string) {
  const suffix = relativePath.split("/").filter(Boolean).map(encodeURIComponent).join("/");
  return `${base}/${suffix}`;
}

export function v3FolderLabel(folder: string, otherLabel: string) {
  return folder === "topics" ? otherLabel : folder;
}
