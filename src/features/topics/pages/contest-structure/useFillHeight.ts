import { useLayoutEffect, useState, type RefObject } from "react";

/** The element that scrolls the page around `element`: its nearest scrolling ancestor, else the document. */
function scroller(element: HTMLElement): HTMLElement {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const { overflowY } = getComputedStyle(parent);
    if ((overflowY === "auto" || overflowY === "scroll") && parent !== document.body) return parent;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

/**
 * The height that makes `ref`'s element fill the rest of the page without the page scrolling: from where it starts
 * to the window's bottom, then less whatever still overflows (the page's bottom padding, margins), read from the
 * page itself rather than guessed. Read again when the window or the page's top changes size.
 */
export function useFillHeight(ref: RefObject<HTMLElement | null>, min = 320): number | null {
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      const page = scroller(element);
      const top = element.getBoundingClientRect().top - (page === document.scrollingElement ? 0 : page.getBoundingClientRect().top);
      const start = Math.floor((page === document.scrollingElement ? window.innerHeight : page.clientHeight) - top);
      element.style.height = `${Math.max(min, start)}px`;
      // What is below it (padding, margins) still makes the page scroll by this much: take it off.
      const overflow = page.scrollHeight - page.clientHeight;
      const fitted = Math.max(min, start - Math.max(0, overflow));
      element.style.height = `${fitted}px`;
      frame = requestAnimationFrame(() => setHeight(fitted));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    window.addEventListener("resize", measure);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); window.removeEventListener("resize", measure); };
  }, [ref, min]);
  return height;
}
