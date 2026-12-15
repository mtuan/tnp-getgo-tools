export const textContentIconThemes = ["violet", "indigo", "blue", "cyan", "teal", "emerald", "lime", "yellow", "amber", "orange", "red", "rose", "pink"] as const;
export type TextContentIconTheme = typeof textContentIconThemes[number];

export const textContentIconColors: Record<TextContentIconTheme, string> = {
  violet: "#7c3aed", indigo: "#4f46e5", blue: "#0284c7", cyan: "#0891b2", teal: "#0d9488", emerald: "#059669", lime: "#65a30d",
  yellow: "#ca8a04", amber: "#f59e0b", orange: "#ea580c", red: "#dc2626", rose: "#e11d48", pink: "#db2777",
};

export interface TextContentIcon {
  type: "text";
  text: string;
  theme: TextContentIconTheme;
  /** ISO 3166-1 alpha-2 country code (or EU), drawn as a flag emoji. */
  flag?: string;
  /** Short region label such as Inter or Euro: up to 6 characters, emoji allowed. */
  region?: string;
}

const flagPattern = /^[A-Z]{2}$/;

/** Counts what a person sees as characters, so an emoji (even a flag) counts once. */
function visibleLength(value: string): number {
  const Segmenter = (Intl as { Segmenter?: new (locale?: string, options?: { granularity: "grapheme" }) => { segment(input: string): Iterable<unknown> } }).Segmenter;
  return Segmenter ? Array.from(new Segmenter(undefined, { granularity: "grapheme" }).segment(value)).length : Array.from(value).length;
}

/** A region label: 1 to 6 visible characters (letters, numbers, symbols or emoji), no line breaks or control characters. */
export function isTextContentIconRegion(value: string): boolean {
  return value.trim() === value && value.length > 0 && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value) && visibleLength(value) <= 6;
}

/** Normalizes a flag code: two letters, uppercased; anything else is dropped. */
export function normalizeTextContentIconFlag(value: unknown): string | undefined {
  const code = typeof value === "string" ? value.trim().toUpperCase() : "";
  return flagPattern.test(code) ? code : undefined;
}

/** Normalizes a region label (see isTextContentIconRegion); anything else is dropped. */
export function normalizeTextContentIconRegion(value: unknown): string | undefined {
  const region = typeof value === "string" ? value.trim() : "";
  return isTextContentIconRegion(region) ? region : undefined;
}

/** The flag emoji for a two-letter code, built from regional indicator symbols. */
export function textContentIconFlagEmoji(code: string): string {
  return Array.from(code.toUpperCase()).map(letter => String.fromCodePoint(0x1f1e6 + letter.charCodeAt(0) - 65)).join("");
}

export type TextContentIconBadge =
  | { kind: "flag"; code: string }
  | { kind: "emoji"; emoji: string }
  | { kind: "text"; text: string };

const regionBadgeEmoji: Record<string, string> = {
  inter: "🌐", international: "🌐", intl: "🌐", world: "🌐", global: "🌐",
  asia: "🌏", africa: "🌍", america: "🌎", americas: "🌎",
};
const regionBadgeFlags: Record<string, string> = { euro: "EU", europe: "EU", eu: "EU" };
const firstEmojiPattern = /\p{Regional_Indicator}{2}|\p{Extended_Pictographic}\uFE0F?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*/u;

/**
 * What the round centre badge of a text icon shows: the country flag; else a known
 * region as its globe or flag (International 🌐, Euro → EU flag); else the first emoji
 * of a custom label; else the label's text.
 */
export function textContentIconBadge(flag?: string, region?: string): TextContentIconBadge | null {
  if (flag) return { kind: "flag", code: flag };
  if (!region) return null;
  const key = region.toLowerCase();
  if (regionBadgeFlags[key]) return { kind: "flag", code: regionBadgeFlags[key] };
  if (regionBadgeEmoji[key]) return { kind: "emoji", emoji: regionBadgeEmoji[key] };
  const emoji = region.match(firstEmojiPattern)?.[0];
  return emoji ? { kind: "emoji", emoji } : { kind: "text", text: region.toLocaleUpperCase() };
}

function withBadges(icon: TextContentIcon, flag: unknown, region: unknown): TextContentIcon {
  const normalizedFlag = normalizeTextContentIconFlag(flag);
  const normalizedRegion = normalizeTextContentIconRegion(region);
  return {
    ...icon,
    ...(normalizedFlag ? { flag: normalizedFlag } : {}),
    ...(normalizedRegion ? { region: normalizedRegion } : {}),
  };
}

export type ContentIcon = string | TextContentIcon;
const colorPattern = /^#[0-9a-f]{6}$/i;
const normalizeColor = (value: unknown) => typeof value === "string" && colorPattern.test(value) ? value.toLowerCase() : null;

export function textContentIconRows(value: string): [string, string] | null {
  const text = value.toLocaleUpperCase();
  const characters = Array.from(text);
  if (!characters.length || /[\p{Z}\p{C}]/u.test(text)) return null;
  const separators = characters
    .map((character, index) => character === "-" ? index : -1)
    .filter(index => index >= 0);
  if (separators.length === 1) {
    const separator = separators[0];
    const top = characters.slice(0, separator).join("");
    const bottom = characters.slice(separator + 1).join("");
    if (top && bottom)
      return Array.from(top).length <= 6 && Array.from(bottom).length <= 6
        ? [top, bottom]
        : null;
  }
  if (characters.length > 12) return null;
  const splitAt = Math.ceil(characters.length / 2);
  return [characters.slice(0, splitAt).join(""), characters.slice(splitAt).join("")];
}

export const isTextContentIconText = (value: string) => textContentIconRows(value) !== null;

export function parseTextContentIcon(value: unknown): TextContentIcon | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const icon = value as Partial<TextContentIcon> & { theme?: TextContentIconTheme };
    const text = typeof icon.text === "string" ? icon.text.toLocaleUpperCase() : "";
    const legacy = icon as Partial<TextContentIcon> & { color?: unknown; backgroundColor?: unknown };
    const color = normalizeColor(legacy.backgroundColor) ?? normalizeColor(legacy.color);
    const theme = textContentIconThemes.includes(icon.theme as TextContentIconTheme)
      ? icon.theme as TextContentIconTheme
      : textContentIconThemes.find(candidate => textContentIconColors[candidate] === color);
    return icon.type === "text" && theme && isTextContentIconText(text)
      ? withBadges({ type: "text", text, theme }, icon.flag, icon.region)
      : null;
  }
  if (typeof value !== "string" || !value.startsWith("text:")) return null;
  const queryAt = value.search(/\?(?:flag|region)=/);
  const badges = new URLSearchParams(queryAt >= 0 ? value.slice(queryAt + 1) : "");
  const parts = value.slice(5, queryAt >= 0 ? queryAt : undefined).split(":");
  const explicitColor = normalizeColor(parts[0]);
  const theme = textContentIconThemes.includes(parts[0] as TextContentIconTheme) ? parts[0] as TextContentIconTheme : null;
  const color = explicitColor ?? (theme ? textContentIconColors[theme] : textContentIconColors.violet);
  const legacyTextColor = normalizeColor(parts[1]);
  const text = (explicitColor || theme ? parts.slice(legacyTextColor ? 2 : 1) : parts).join(":").toLocaleUpperCase();
  const resolvedTheme = theme ?? textContentIconThemes.find(candidate => textContentIconColors[candidate] === color) ?? "violet";
  return isTextContentIconText(text)
    ? withBadges({ type: "text", text, theme: resolvedTheme }, badges.get("flag"), badges.get("region"))
    : null;
}

export function createTextContentIcon(text: string, theme: TextContentIconTheme, badges: { flag?: string; region?: string } = {}): TextContentIcon {
  return withBadges({ type: "text", text: text.toLocaleUpperCase(), theme }, badges.flag, badges.region);
}

/**
 * The published string form, `text:<theme>:<text>`. It never carries the flag
 * or region, so app versions that predate them keep rendering the icon as before;
 * the flag and region travel only as extra fields of the stored icon object.
 */
export function legacyContentIcon(icon: ContentIcon | undefined): string | undefined {
  return typeof icon === "string" ? icon : icon ? `text:${icon.theme}:${icon.text}` : undefined;
}
