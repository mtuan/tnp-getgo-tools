import { readPreference, writePreference } from "../../../shared/ui/preferences.js";

export type InterfaceScale = "default" | "large" | "larger";

export const interfaceScaleOptions: ReadonlyArray<{ id: InterfaceScale; fontSizeIncrease: number }> = [
  { id: "default", fontSizeIncrease: 0 },
  { id: "large", fontSizeIncrease: 2 },
  { id: "larger", fontSizeIncrease: 4 },
];

const preferenceKey = "interface-scale:v1";

export function readInterfaceScale(): InterfaceScale {
  const value = readPreference<unknown>(preferenceKey, "default");
  return interfaceScaleOptions.some(option => option.id === value) ? value as InterfaceScale : "default";
}

export function applyInterfaceScale(value: InterfaceScale): void {
  const fontSizeIncrease = interfaceScaleOptions.find(option => option.id === value)?.fontSizeIncrease ?? 0;
  document.documentElement.style.removeProperty("zoom");
  document.documentElement.style.setProperty("--interface-font-size-increase", `${fontSizeIncrease}px`);
  document.documentElement.dataset.interfaceScale = value;
}

export function writeInterfaceScale(value: InterfaceScale): void {
  writePreference(preferenceKey, value);
  applyInterfaceScale(value);
}
