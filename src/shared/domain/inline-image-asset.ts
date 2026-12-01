export function inlineImageAssetReferences(text: string): string[] {
  return Array.from(text.matchAll(/!\[[^\]\r\n]*\]\((asset:[^\s)]+)\)/g), match => match[1]);
}
