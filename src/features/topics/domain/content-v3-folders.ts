export function v3TopicFolder(filePath: string) {
  return /(?:^|[\\/])content-v3[\\/](?:topics[\\/])?([A-Z][A-Z0-9_-]*)[\\/]/.exec(filePath)?.[1] ?? "topics";
}

export function v3FolderLabel(folder: string, otherLabel: string) {
  return folder === "topics" ? otherLabel : folder;
}
