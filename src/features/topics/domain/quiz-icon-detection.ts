import {
  createTextContentIcon,
  parseTextContentIcon,
  textContentIconThemes,
  type TextContentIcon,
  type TextContentIconTheme,
} from "../../../shared/domain/content-icon.js";

/** What a quiz's title and ID say about its year, country and region. */
export interface DetectedQuizIconParts {
  year?: string;
  flag?: string;
  region?: string;
}

/** Regions recognised in titles, and what each one stores on the icon. */
const regionRules: Array<{ pattern: RegExp; flag?: string; region: string }> = [
  { pattern: /\b(?:euro|europe|european)\b/, flag: "EU", region: "Euro" },
  { pattern: /\b(?:inter|international|intl|ksf)\b/, region: "Inter" },
  { pattern: /\basia\b/, region: "Asia" },
  { pattern: /\bafrica\b/, region: "Africa" },
];

/** Other ways titles name a country, beyond its English name. Upper-case keys match case-sensitively. */
const countryAliases: Record<string, string> = {
  "usa": "US", "united states of america": "US", "u.s.a": "US",
  "uk": "GB", "britain": "GB", "great britain": "GB", "england": "GB",
  "viet nam": "VN", "korea": "KR", "hong kong": "HK", "macau": "MO", "macao": "MO",
  "russia": "RU", "czech republic": "CZ", "holland": "NL",
};
/** Region codes that are not countries; regions are handled by regionRules. */
const notCountries = new Set(["EU", "UN", "EZ", "QO", "XA", "XB", "ZZ", "AQ"]);

let countryNames: Array<{ name: string; code: string }> | null = null;

/** Every country's English name (from Intl) plus the aliases, longest first so "South Korea" wins over "Korea". */
function countries(): Array<{ name: string; code: string }> {
  if (countryNames) return countryNames;
  const names = new Map<string, string>(Object.entries(countryAliases));
  const display = new Intl.DisplayNames(["en"], { type: "region", fallback: "code" });
  for (let first = 65; first <= 90; first++) {
    for (let second = 65; second <= 90; second++) {
      const code = String.fromCharCode(first, second);
      if (notCountries.has(code)) continue;
      const name = display.of(code);
      if (name && name !== code) names.set(name.toLowerCase(), code);
    }
  }
  countryNames = [...names].map(([name, code]) => ({ name, code })).sort((left, right) => right.name.length - left.name.length);
  return countryNames;
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Turns a title or ID into lower-case words separated by single spaces ("ikmc-benjamin-2009-euro" → "ikmc benjamin 2009 euro"). */
function words(value: string): string {
  return ` ${value.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, " ").trim()} `;
}

/** The first plausible contest year (1950–2099) in a piece of text. */
export function detectYear(value: string): string | undefined {
  return value.match(/(?<!\d)(19[5-9]\d|20\d\d)(?!\d)/)?.[1];
}

/**
 * Detects the year, country flag and region of a quiz. The title is read first; the quiz
 * ID fills in what the title leaves out (IDs often end in "-euro"). The stored year field
 * is not used: imports often default it to the import year.
 */
export function detectQuizIconParts(title: string, id: string): DetectedQuizIconParts {
  const year = detectYear(title) ?? detectYear(id);
  const haystacks = [words(title), words(id)];
  let flag: string | undefined;
  for (const text of haystacks) {
    const match = countries().find(({ name }) => new RegExp(` ${escapeRegExp(name)} `).test(text));
    if (match) { flag = match.code; break; }
  }
  let region: string | undefined;
  for (const text of haystacks) {
    const rule = regionRules.find(({ pattern }) => pattern.test(text));
    if (rule) {
      region = rule.region;
      flag ??= rule.flag;
      break;
    }
  }
  return { ...(year ? { year } : {}), ...(flag ? { flag } : {}), ...(region ? { region } : {}) };
}

/** The theme most quizzes in a folder already use (ties go to the one seen first), if any. */
export function dominantTheme(icons: unknown[]): TextContentIconTheme | undefined {
  const counts = new Map<TextContentIconTheme, number>();
  for (const icon of icons) {
    const theme = parseTextContentIcon(icon)?.theme;
    if (theme) counts.set(theme, (counts.get(theme) ?? 0) + 1);
  }
  let best: TextContentIconTheme | undefined;
  for (const [theme, count] of counts) if (!best || count > counts.get(best)!) best = theme;
  return best;
}

export type QuizIconPlan =
  | { action: "set"; icon: TextContentIcon; changed: boolean }
  | { action: "skip"; reason: string };

/**
 * The icon a quiz should have. A text icon keeps its theme and gets the detected year,
 * flag and region (its text stays when no year is found); a quiz without an icon gets
 * the folder's theme. Image, emoji and symbol icons are left alone.
 */
export function planQuizIcon(current: unknown, detected: DetectedQuizIconParts, folderTheme: TextContentIconTheme | undefined): QuizIconPlan {
  const existing = parseTextContentIcon(current);
  const hasOtherIcon = !existing && current !== undefined && current !== null && current !== "";
  if (hasOtherIcon) return { action: "skip", reason: "has an image, emoji or symbol icon" };
  const text = detected.year ?? existing?.text;
  if (!text) return { action: "skip", reason: "no year found and no text icon" };
  const theme = existing?.theme ?? folderTheme ?? textContentIconThemes[0];
  const icon = createTextContentIcon(text, theme, { flag: detected.flag, region: detected.region });
  return { action: "set", icon, changed: JSON.stringify(icon) !== JSON.stringify(current) };
}
