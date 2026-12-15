import euBadgeUrl from "./eu-text-badge.svg?url"

/**
 * Country flags for text icons, bundled from the flag-icons package (MIT).
 * Each flag becomes its own small SVG asset; only the URL map is in the bundle.
 */
const flagModules = import.meta.glob<string>("../../../node_modules/flag-icons/flags/4x3/*.svg", {
  eager: true,
  query: "?url",
  import: "default",
})

const flagUrls = new Map(Object.entries(flagModules).map(([file, url]) => [
  file.slice(file.lastIndexOf("/") + 1, -".svg".length).toUpperCase(),
  url,
]))

/** The bundled flag image for a two-letter code (ISO 3166-1, plus EU and UN), if there is one. */
export function contentIconFlagUrl(code: string): string | undefined {
  return flagUrls.get(code.toUpperCase())
}

/** Every two-letter code with a bundled flag, including EU. */
export function contentIconFlagCodes(): string[] {
  return Array.from(flagUrls.keys()).filter(code => /^[A-Z]{2}$/.test(code))
}

const roundFlagModules = import.meta.glob<string>("../../../node_modules/flag-icons/flags/1x1/*.svg", {
  eager: true,
  query: "?url",
  import: "default",
})

const roundFlagUrls = new Map(Object.entries(roundFlagModules).map(([file, url]) => [
  file.slice(file.lastIndexOf("/") + 1, -".svg".length).toUpperCase(),
  url,
]))

// The official EU flag's small stars vanish at badge size, so badges show a yellow "EU" on blue.
roundFlagUrls.set("EU", euBadgeUrl)

/** The square (1:1) version of a flag, for round badges. */
export function contentIconRoundFlagUrl(code: string): string | undefined {
  return roundFlagUrls.get(code.toUpperCase())
}
