import { useRef, type CSSProperties } from "react";
import { useFittedMath } from "./fittedMath";

/** Renders a formula on its own line(s) that never runs past its box. */
export function DisplayMath({ latex, style }: { latex: string; style: CSSProperties }) {
  const ref = useRef<HTMLSpanElement>(null);
  const html = useFittedMath(ref, latex, true);
  return <span className="getgo-math-block getgo-math-wrap" style={style}>
    <span ref={ref} className="getgo-math-whole" dangerouslySetInnerHTML={{ __html: html }} />
  </span>;
}
