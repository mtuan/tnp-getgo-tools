/** Keep ordinary inline fractions legible without changing explicit text/display fraction commands. */
export function normalizeInlineFractionStyle(latex: string, inline: boolean): string {
  if (!inline || !/\\frac\b/.test(latex)) return latex;
  return latex.replace(/\\frac\b/g, "\\dfrac");
}
