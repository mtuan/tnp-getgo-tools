import { ArrowLeftRight, Check, Languages, Moon, Settings, Sun, Type } from "lucide-react";
import { useEffect, useState } from "react";
import * as ui from "../../../shared/ui/index.js";
import {
  applyInterfaceScale,
  interfaceScaleOptions,
  readInterfaceScale,
  writeInterfaceScale,
  type InterfaceScale,
} from "../domain/interface-scale-preference.js";

type Copy = {
  interfaceSize: string;
  interfaceSizeDefault: string;
  interfaceSizeLarge: string;
  interfaceSizeLarger: string;
  appearance: string;
  appearanceLight: string;
  appearanceDark: string;
  language: string;
  languageEnglish: string;
  languageVietnamese: string;
  version: string;
  switchToV1: string;
};

export function InterfaceScaleMenu({ copy, locale, dark, onLocaleChange, onAppearanceChange, onVersionChange }: {
  copy: Copy;
  locale: "en" | "vi";
  dark: boolean;
  onLocaleChange(locale: "en" | "vi"): void;
  onAppearanceChange(appearance: "light" | "dark"): void;
  onVersionChange(): void;
}) {
  const [value, setValue] = useState<InterfaceScale>(readInterfaceScale);

  useEffect(() => applyInterfaceScale(value), [value]);

  const labels: Record<InterfaceScale, string> = {
    default: copy.interfaceSizeDefault,
    large: copy.interfaceSizeLarge,
    larger: copy.interfaceSizeLarger,
  };

  return <ui.ActionMenu
    iconButton
    label={copy.interfaceSize}
    buttonClassName="route-common-action route-interface-scale"
    menuClassName="route-settings-menu"
    triggerIcon={<Settings size={17} />}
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
      { id: "appearance-light", label: copy.appearanceLight, icon: Sun, trailingIcon: !dark ? Check : undefined, onSelect: () => onAppearanceChange("light") },
      { id: "appearance-dark", label: copy.appearanceDark, icon: Moon, trailingIcon: dark ? Check : undefined, onSelect: () => onAppearanceChange("dark") },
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
