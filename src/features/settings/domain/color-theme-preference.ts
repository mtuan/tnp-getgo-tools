import { readPreference, writePreference } from "../../../shared/ui/preferences.js";

/** Accent palettes, modeled on the HayHay Tools color themes. Light/Dark appearance stays independent. */
export const colorThemes = ["indigo", "violet", "blue", "orange", "emerald", "green"] as const;
export type ColorTheme = (typeof colorThemes)[number];

/** The 600 shade of each palette, shown as the menu swatch. Keep in step with the --accent-* scales in styles.css. */
export const colorThemeSwatches: Record<ColorTheme, string> = {
  indigo: "#4f46e5",
  violet: "#7c3aed",
  blue: "#2563eb",
  orange: "#ea580c",
  emerald: "#059669",
  green: "#16a34a",
};

const preferenceKey = "color-theme:v1";

export function readColorTheme(): ColorTheme {
  const value = readPreference<unknown>(preferenceKey, "indigo");
  return colorThemes.includes(value as ColorTheme) ? value as ColorTheme : "indigo";
}

export function applyColorTheme(value: ColorTheme): void {
  document.documentElement.dataset.colorTheme = value;
}

export function writeColorTheme(value: ColorTheme): void {
  writePreference(preferenceKey, value);
  applyColorTheme(value);
}
