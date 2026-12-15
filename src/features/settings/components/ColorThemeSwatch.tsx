import type { ComponentType } from "react";
import { colorThemeSwatches, type ColorTheme } from "../domain/color-theme-preference.js";

/** A round color chip sized like a Lucide icon, so it fits the action menu's icon slot. */
export function ColorThemeSwatch({ theme, className = "" }: { theme: ColorTheme; className?: string }) {
  return <span className={`color-theme-swatch ${className}`.trim()} aria-hidden="true" style={{ background: colorThemeSwatches[theme] }} />;
}

export const colorThemeSwatchIcons = Object.fromEntries(
  Object.keys(colorThemeSwatches).map(theme => [theme, ({ className }: { className?: string }) => <ColorThemeSwatch theme={theme as ColorTheme} className={className} />]),
) as Record<ColorTheme, ComponentType<{ className?: string }>>;
