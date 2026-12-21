import katex from "katex";
import { mathTextSourceRanges } from "@tnp/getgo-logics/quiz-builder";

/**
 * Every formula in `text` that KaTeX cannot render, as "`formula`: KaTeX's message". The app renders with
 * throwOnError false, so an unsupported command such as `\hfill` or an array column spec such as `r@{\;}l` would
 * otherwise be saved and show up as red source text.
 */
export function latexRenderErrors(text: string): string[] {
  return mathTextSourceRanges(text).flatMap(({ value }) => {
    try {
      katex.renderToString(value.latex, { displayMode: !value.inline, throwOnError: true, strict: "ignore" });
      return [];
    } catch (error) {
      const message = (error instanceof Error ? error.message : String(error)).replace(/\s+/g, " ").slice(0, 200);
      const formula = value.latex.replace(/\s+/g, " ").trim();
      return [`\`${formula.length > 120 ? `${formula.slice(0, 117)}...` : formula}\`: ${message}`];
    }
  });
}

/** The KaTeX errors of several labelled texts, each prefixed with its label. */
export function labelledLatexRenderErrors(texts: Iterable<[label: string, text: string]>): string[] {
  return [...texts].flatMap(([label, text]) => latexRenderErrors(text).map(error => `${label}: ${error}`));
}
