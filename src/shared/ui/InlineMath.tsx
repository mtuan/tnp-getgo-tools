import { Fragment, useLayoutEffect, useRef, type CSSProperties } from "react";
import katex from "katex";
import { splitInlineLatexAtCommas } from "./mathBreaks";

/** The nearest ancestor that is not inline: the box whose width a line can use. */
function lineContainer(element: HTMLElement): HTMLElement | null {
  let current = element.parentElement;
  while (current && getComputedStyle(current).display.startsWith("inline")) current = current.parentElement;
  return current;
}

/** Lets a piece that is wider than the whole line scroll sideways instead of running past it. */
function fitPieces(wrapper: HTMLElement, container: HTMLElement) {
  const style = getComputedStyle(container);
  const available = container.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
  for (const piece of wrapper.querySelectorAll<HTMLElement>(":scope > .getgo-math-piece")) {
    const overflowing = piece.classList.contains("is-overflowing")
      ? piece.scrollWidth > piece.clientWidth + 1
      : piece.getBoundingClientRect().width > available + 1;
    piece.classList.toggle("is-overflowing", overflowing);
  }
}

/**
 * Renders an inline formula. Long lists are cut at their top-level commas into
 * separate KaTeX pieces so the line wraps between them; a piece that still
 * doesn't fit scrolls sideways. With `nowrap`, the formula stays on one line.
 */
export function InlineMath({ latex, nowrap, style }: { latex: string; nowrap: boolean; style: CSSProperties }) {
  const ref = useRef<HTMLSpanElement>(null);
  const pieces = splitInlineLatexAtCommas(latex).map(piece =>
    katex.renderToString(piece, { displayMode: false, throwOnError: false, strict: "warn" }));

  useLayoutEffect(() => {
    const wrapper = ref.current;
    if (nowrap || !wrapper) return;
    const container = lineContainer(wrapper);
    if (!container) return;
    let cancelled = false;
    const fit = () => { if (!cancelled) fitPieces(wrapper, container); };
    fit();
    void document.fonts?.ready.then(fit);
    const observer = new ResizeObserver(fit);
    observer.observe(container);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [latex, nowrap]);

  return <span ref={ref} className={`getgo-math-inline ${nowrap ? "getgo-math-nowrap" : "getgo-math-wrap"}`} style={style}>
    {pieces.map((html, index) => <Fragment key={index}>
      {index > 0 && " "}
      <span className="getgo-math-piece" dangerouslySetInnerHTML={{ __html: html }} />
    </Fragment>)}
  </span>;
}
