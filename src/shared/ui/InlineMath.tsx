import { Fragment, useRef, type CSSProperties } from "react";
import { useFittedMath } from "./fittedMath";
import { splitInlineLatexAtCommas } from "./mathBreaks";

function InlinePiece({ latex, enabled }: { latex: string; enabled: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const html = useFittedMath(ref, latex, false, enabled);
  return <span ref={ref} className="getgo-math-piece" dangerouslySetInnerHTML={{ __html: html }} />;
}

/**
 * Renders an inline formula. Long lists are cut at their top-level commas into
 * separate KaTeX pieces so the line wraps between them; a piece that still
 * doesn't fit is shrunk or wrapped further. With `nowrap`, the formula stays on one line.
 */
export function InlineMath({ latex, nowrap, style }: { latex: string; nowrap: boolean; style: CSSProperties }) {
  return <span className={`getgo-math-inline ${nowrap ? "getgo-math-nowrap" : "getgo-math-wrap"}`} style={style}>
    {splitInlineLatexAtCommas(latex).map((piece, index) => <Fragment key={index}>
      {index > 0 && " "}
      <InlinePiece enabled={!nowrap} latex={piece} />
    </Fragment>)}
  </span>;
}
