export function relativeTime(value: string, locale: "en" | "vi", style: Intl.RelativeTimeFormatStyle = "long"): string {
  const elapsedSeconds = Math.round((new Date(value).getTime() - Date.now()) / 1_000);
  const absoluteSeconds = Math.abs(elapsedSeconds);
  const formatter = new Intl.RelativeTimeFormat(locale === "vi" ? "vi" : "en", { numeric: "auto", style });
  if (absoluteSeconds < 60) return formatter.format(elapsedSeconds, "second");
  if (absoluteSeconds < 3_600) return formatter.format(Math.round(elapsedSeconds / 60), "minute");
  if (absoluteSeconds < 86_400) return formatter.format(Math.round(elapsedSeconds / 3_600), "hour");
  if (absoluteSeconds < 2_592_000) return formatter.format(Math.round(elapsedSeconds / 86_400), "day");
  if (absoluteSeconds < 31_536_000) return formatter.format(Math.round(elapsedSeconds / 2_592_000), "month");
  return formatter.format(Math.round(elapsedSeconds / 31_536_000), "year");
}
