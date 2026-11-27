export function editorModelUri(path: string): string {
  const normalized = path.replaceAll("\\", "/");
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(normalized)) return normalized;
  const absolutePath = normalized.startsWith("/")
    ? normalized
    : `/${normalized}`;
  return `file://${absolutePath}`;
}
