import { hasVietnameseLetters } from "./vietnamese-choices.js";

const optionLine = /^\s*(?:[-*] +)?\*{0,2}(?:\(([A-Z])\)|([A-Z])[.):])\*{0,2}[ \t]+(?=\S)/u;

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

/** The options printed under the Vietnamese question, by letter, that say something else than the English ones: they become `choices_vn`. */
export function vietnameseChoicesInPrompt(vi: unknown, en: unknown, choices?: Record<string, unknown>): Record<string, string> {
  const stem = withoutVietnameseOptions(vi, en, choices);
  if (stem === undefined || typeof vi !== "string") return {};
  const keys = Object.keys(choices ?? {}).sort();
  const lines = vi.trimEnd().split(/\r?\n/u).slice(-keys.length);
  return Object.fromEntries(keys.flatMap((key, index) => {
    const text = lines[index].replace(optionLine, "").replace(/\\$/u, "").trim();
    const english = choices?.[key];
    return typeof english === "string" && !english.startsWith("asset:") && hasVietnameseLetters(text) && text !== english.trim() ? [[key, text]] : [];
  }));
}
