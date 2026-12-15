import { ArrowLeftRight, Check, Languages, Monitor, Moon, Settings, Sparkles, Sun, Type } from "lucide-react";
import { useEffect, useState } from "react";
import * as ui from "../../../shared/ui/index.js";
import {
  applyInterfaceScale,
  interfaceScaleOptions,
  readInterfaceScale,
  writeInterfaceScale,
  type InterfaceScale,
} from "../domain/interface-scale-preference.js";
import { colorThemes, readColorTheme, writeColorTheme, type ColorTheme } from "../domain/color-theme-preference.js";
import { colorThemeSwatchIcons } from "./ColorThemeSwatch.js";
import { aiCliProviderIds, aiCliProviderLabels, type AiCliProviderPreference } from "../../../shared/domain/ai-cli-provider.js";
import { ClaudeCodeLogo, CodexLogo } from "../../ai/components/AiProviderLogo.js";

export type AppearanceSource = "system" | "light" | "dark";
const providerLogos = { codex: CodexLogo, "claude-code": ClaudeCodeLogo };

type Copy = {
  interfaceSize: string;
  interfaceSizeDefault: string;
  interfaceSizeLarge: string;
  interfaceSizeLarger: string;
  appearance: string;
  appearanceLight: string;
  appearanceDark: string;
  appearanceAuto: string;
  colorTheme: string;
  colorThemeIndigo: string;
  colorThemeViolet: string;
  colorThemeBlue: string;
  colorThemeOrange: string;
  colorThemeEmerald: string;
  colorThemeGreen: string;
  aiProvider: string;
  aiProviderAuto: string;
  language: string;
  languageEnglish: string;
  languageVietnamese: string;
  version: string;
  switchToV1: string;
};

/** Header gear menu: text size, appearance (Auto follows the system), color theme, AI provider, language and version. */
export function InterfaceScaleMenu({ copy, locale, appearance, aiProvider, onLocaleChange, onAppearanceChange, onAiProviderChange, onVersionChange, onOpen }: {
  copy: Copy;
  locale: "en" | "vi";
  appearance: AppearanceSource | undefined;
  aiProvider: AiCliProviderPreference;
  onLocaleChange(locale: "en" | "vi"): void;
  onAppearanceChange(appearance: AppearanceSource): void;
  /** Same preference as Settings > AI provider and the Jobs page picker. */
  onAiProviderChange(provider: AiCliProviderPreference): void;
  onVersionChange(): void;
  onOpen?(): void;
}) {
  const [value, setValue] = useState<InterfaceScale>(readInterfaceScale);

  useEffect(() => applyInterfaceScale(value), [value]);
  const [colorTheme, setColorTheme] = useState<ColorTheme>(readColorTheme);

  const labels: Record<InterfaceScale, string> = {
    default: copy.interfaceSizeDefault,
    large: copy.interfaceSizeLarge,
    larger: copy.interfaceSizeLarger,
  };
  const colorThemeLabels: Record<ColorTheme, string> = {
    indigo: copy.colorThemeIndigo,
    violet: copy.colorThemeViolet,
    blue: copy.colorThemeBlue,
    orange: copy.colorThemeOrange,
    emerald: copy.colorThemeEmerald,
    green: copy.colorThemeGreen,
  };

  return <ui.ActionMenu
    iconButton
    label={copy.interfaceSize}
    buttonClassName="route-common-action route-interface-scale"
    menuClassName="route-settings-menu"
    triggerIcon={<Settings size={17} />}
    onOpen={onOpen}
    items={[
      { id: "interface-label", type: "label", label: copy.interfaceSize },
      ...interfaceScaleOptions.map(option => ({
        id: `interface-${option.id}`,
        label: labels[option.id],
        icon: Type,
        trailingIcon: option.id === value ? Check : undefined,
        onSelect: () => {
          setValue(option.id);
          writeInterfaceScale(option.id);
        },
      })),
      { id: "appearance-separator", type: "separator" },
      { id: "appearance-label", type: "label", label: copy.appearance },
      { id: "appearance-system", label: copy.appearanceAuto, icon: Monitor, trailingIcon: appearance === "system" ? Check : undefined, onSelect: () => onAppearanceChange("system") },
      { id: "appearance-light", label: copy.appearanceLight, icon: Sun, trailingIcon: appearance === "light" ? Check : undefined, onSelect: () => onAppearanceChange("light") },
      { id: "appearance-dark", label: copy.appearanceDark, icon: Moon, trailingIcon: appearance === "dark" ? Check : undefined, onSelect: () => onAppearanceChange("dark") },
      { id: "color-theme-separator", type: "separator" },
      { id: "color-theme-label", type: "label", label: copy.colorTheme },
      ...colorThemes.map(theme => ({
        id: `color-theme-${theme}`,
        label: colorThemeLabels[theme],
        icon: colorThemeSwatchIcons[theme],
        trailingIcon: theme === colorTheme ? Check : undefined,
        onSelect: () => {
          setColorTheme(theme);
          writeColorTheme(theme);
        },
      })),
      { id: "ai-provider-separator", type: "separator" },
      { id: "ai-provider-label", type: "label", label: copy.aiProvider },
      { id: "ai-provider-auto", label: copy.aiProviderAuto, icon: Sparkles, trailingIcon: aiProvider === "auto" ? Check : undefined, onSelect: () => onAiProviderChange("auto") },
      ...aiCliProviderIds.map(provider => ({
        id: `ai-provider-${provider}`,
        label: aiCliProviderLabels[provider],
        icon: providerLogos[provider],
        trailingIcon: aiProvider === provider ? Check : undefined,
        onSelect: () => onAiProviderChange(provider),
      })),
      { id: "language-separator", type: "separator" },
      { id: "language-label", type: "label", label: copy.language },
      { id: "language-en", label: copy.languageEnglish, icon: Languages, trailingIcon: locale === "en" ? Check : undefined, onSelect: () => onLocaleChange("en") },
      { id: "language-vi", label: copy.languageVietnamese, icon: Languages, trailingIcon: locale === "vi" ? Check : undefined, onSelect: () => onLocaleChange("vi") },
      { id: "version-separator", type: "separator" },
      { id: "version-label", type: "label", label: copy.version },
      { id: "version-v1", label: copy.switchToV1, icon: ArrowLeftRight, onSelect: onVersionChange },
    ]}
  />;
}
