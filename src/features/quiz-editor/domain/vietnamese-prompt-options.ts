const optionLine = /^\s*(?:[-*] +)?\*{0,2}(?:\(([A-Z])\)|([A-Z])[.):])\*{0,2}[ \t]+\S/u;

export function withoutVietnameseOptions(vi: unknown, en: unknown, choices?: Record<string, unknown>) {
  if (typeof vi !== 'string' || typeof en !== 'string') return undefined;
  if (en.split(/\r?\n/u).some(line => optionLine.test(line))) return undefined;
  const keys = Object.keys(choices ?? {}).sort();
  if (keys.length < 2 || !keys.every((key, index) => key === String.fromCharCode(65 + index))) return undefined;
  const lines = vi.trimEnd().split(/\r?\n/u);
  const start = lines.length - keys.length;
  if (start < 1 || lines.slice(0, start).some(line => optionLine.test(line))) return undefined;
  if (!lines.slice(start).every((line, index) => {
    const option = optionLine.exec(line);
    return option && (option[1] ?? option[2]) === keys[index];
  })) return undefined;
  return lines.slice(0, start).join('\n').trimEnd().replace(/\\$/u, '').trimEnd() || undefined;
}
