import { useLayoutEffect, useRef, type CSSProperties } from "react";
import katex from "katex";
import { splitStackedLatex } from "./mathBreaks";

/** The smallest size a wide formula shrinks to; below this it is hard to read. */
const MIN_SCALE = 0.8;

const render = (latex: string) => katex.renderToString(latex, { displayMode: true, throwOnError: false, strict: "warn" });

/**
 * Keeps a display formula inside its box. One that fits is left as it is. A wider one, in this order: wraps after + and
 * = (CSS), shrinks a little, shows the lines of an `aligned` block as separate lines that wrap, and scrolls sideways.
 */
function fitDisplayMath(container: HTMLElement, fontSize: CSSProperties["fontSize"], stacked: boolean) {
  const base = typeof fontSize === "number" ? `${fontSize}px` : fontSize;
  const setScale = (scale: number) => {
    if (scale === 1) container.style.fontSize = base ?? "";
    else container.style.fontSize = base ? `calc(${base} * ${scale})` : `${scale}em`;
  };
  const neededScale = () => container.scrollWidth > container.clientWidth + 1
    ? Math.floor(container.clientWidth / container.scrollWidth * 1000) / 1000 : 1;
  container.classList.remove("is-overflowing", "is-stacked");
  setScale(1);
  if (!container.clientWidth) return;
  let scale = neededScale();
  if (scale < MIN_SCALE && stacked) {
    container.classList.add("is-stacked");
    scale = neededScale();
  }
  setScale(Math.max(scale, MIN_SCALE));
  if (scale < MIN_SCALE) container.classList.add("is-overflowing");
}

/** Renders a formula on its own line(s) that never runs past its box. */
export function DisplayMath({ latex, style }: { latex: string; style: CSSProperties }) {
  const ref = useRef<HTMLSpanElement>(null);
  const lines = splitStackedLatex(latex);
  const stacked = lines !== null;

  useLayoutEffect(() => {
    const container = ref.current;
    if (!container) return;
    let cancelled = false;
    const fit = () => { if (!cancelled) fitDisplayMath(container, style.fontSize, stacked); };
    fit();
    void document.fonts?.ready.then(fit);
    const observer = new ResizeObserver(fit);
    observer.observe(container);
    if (container.parentElement) observer.observe(container.parentElement);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [latex, stacked, style.fontSize]);

  return <span ref={ref} className="getgo-math-block getgo-math-wrap" style={style}>
    <span className="getgo-math-whole" dangerouslySetInnerHTML={{ __html: render(latex) }} />
    {lines && <span className="getgo-math-lines">
      {lines.map((line, index) => <span key={index} dangerouslySetInnerHTML={{ __html: render(line) }} />)}
    </span>}
  </span>;
}
