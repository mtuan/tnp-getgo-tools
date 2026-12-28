import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import katex from "katex";
import { narrowerLatex } from "./mathBreaks";

/** The smallest size a formula shrinks to so that it stays on one line. */
const MIN_LINE_SCALE = 0.8;
/** The smallest size it shrinks to when it wraps in more places, while there is still another way to wrap it. */
const MIN_WRAP_SCALE = 0.9;

/** The other ways to draw a formula as HTML, made only when the formula is too wide. One KaTeX can't draw is left out. */
function renderNarrower(latex: string, displayMode: boolean): string[] {
  return narrowerLatex(latex).flatMap(lines => {
    try {
      return [lines.map(line => `<span class="getgo-math-line">${
        katex.renderToString(line, { displayMode, throwOnError: true, strict: "ignore" })}</span>`).join("")];
    } catch {
      return [];
    }
  });
}

/** The width of the formula on one line, and of its widest part that can't wrap. */
function measure(host: HTMLElement) {
  let line = 0;
  let longest = 0;
  let widest = 0;
  for (const part of host.querySelectorAll<HTMLElement>(".katex-html > *")) {
    if (part.classList.contains("katex-newline") || !part.previousElementSibling) line = 0;
    if (!part.classList.contains("katex-base")) continue;
    const width = Number.parseFloat(getComputedStyle(part).width) || 0;
    line += width;
    longest = Math.max(longest, line);
    widest = Math.max(widest, width);
  }
  return { longest, widest };
}

/** The boxes that limit the formula's width: inline boxes around it that size to their content, then the block. */
function lineContainers(element: HTMLElement): HTMLElement[] {
  const containers: HTMLElement[] = [];
  for (let current = element.parentElement; current; current = current.parentElement) {
    const { display } = getComputedStyle(current);
    if (display === "inline" || display === "contents") continue;
    containers.push(current);
    if (!display.startsWith("inline")) break;
  }
  return containers;
}

/** The width inside the container's padding, with its fraction: clientWidth is a whole number, which can be too small. */
function contentWidth(container: HTMLElement) {
  const style = getComputedStyle(container);
  const px = (value: string) => Number.parseFloat(value) || 0;
  const padding = px(style.paddingLeft) + px(style.paddingRight);
  const rounded = container.clientWidth - padding;
  const exact = px(style.width)
    - (style.boxSizing === "border-box" ? padding + px(style.borderLeftWidth) + px(style.borderRightWidth) : 0);
  // They differ by more than the rounding when a scrollbar takes space.
  return Math.abs(exact - rounded) <= 1 ? exact : rounded;
}

/** The HTML each formula shows now; innerHTML can't tell, because the browser rewrites it. */
const shown = new WeakMap<HTMLElement, string>();

/**
 * Fits a formula into its line, never cutting it off or scrolling. One that fits is left as it is. Otherwise, in this
 * order: it shrinks a little to stay on one line, wraps after its outer + and =, wraps in more places (narrowerLatex),
 * and only when none of that is enough it shrinks further.
 */
function fitFormula(host: HTMLElement, container: HTMLElement, original: string, narrower: () => string[]) {
  const show = (html: string, scale: number, oneLine = false) => {
    if (shown.get(host) !== html) {
      host.innerHTML = html;
      shown.set(host, html);
    }
    host.style.fontSize = scale < 1 ? `${Math.floor(scale * 1000) / 1000}em` : "";
    host.classList.toggle("is-one-line", oneLine);
  };
  show(original, 1);
  const available = contentWidth(container) - 1;
  if (available <= 0) return;
  const { longest, widest } = measure(host);
  // Adding up the parts can be a hair more than a box that sizes to its content.
  if (longest <= available + 1.1) return;
  if (available / longest >= MIN_LINE_SCALE) return show(original, available / longest, true);
  if (widest <= available) return;
  let best = { html: original, scale: available / widest };
  for (const html of narrower()) {
    show(html, 1);
    const scale = Math.min(1, available / measure(host).widest);
    if (scale > best.scale) best = { html, scale };
    if (scale >= MIN_WRAP_SCALE) break;
  }
  show(best.html, best.scale);
}

/** The formula's normal HTML for `ref`'s element, which is then kept fitted when the width or text size changes. */
export function useFittedMath(ref: RefObject<HTMLElement | null>, latex: string, displayMode: boolean, enabled = true): string {
  const html = useMemo(() => katex.renderToString(latex, { displayMode, throwOnError: false, strict: "warn" }), [latex, displayMode]);
  const rendered = useRef("");

  useLayoutEffect(() => {
    const host = ref.current;
    if (!enabled || !host) return;
    // React has just put new HTML in place; otherwise an earlier fit may have replaced it.
    if (rendered.current !== html) shown.set(host, html);
    rendered.current = html;
    const containers = lineContainers(host);
    if (!containers.length) return;
    let options: string[] | undefined;
    let cancelled = false;
    let fitted = "";
    const size = () => `${containers.map(container => container.clientWidth).join()} ${getComputedStyle(host.parentElement!).fontSize}`;
    const fit = () => {
      if (cancelled) return;
      fitFormula(host, containers[0], html, () => options ??= renderNarrower(latex, displayMode));
      fitted = size();
    };
    fit();
    void document.fonts?.ready.then(fit);
    const observer = new ResizeObserver(() => { if (size() !== fitted) fit(); });
    for (const container of containers) observer.observe(container);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [ref, html, latex, displayMode, enabled]);

  return html;
}
