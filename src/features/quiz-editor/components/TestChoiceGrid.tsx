import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CHOICE_GAP, chooseChoiceColumns, type ChoiceSize } from "@tnp/getgo-logics/runtime";

/**
 * The options of a tested question, side by side where the GetGo app puts them so: ChoiceGrid in tnp-getgo-web. Give it
 * a new `key` when the options change. Each option marks itself with `data-choice`, and its content with
 * `data-choice-content` ("picture" when it may shrink).
 */
export function TestChoiceGrid({ stacked, several, children }: {
  /** Always one option per row. */
  stacked: boolean;
  several: boolean;
  children(layout: { sideBySide: boolean; pictureScale: number }): ReactNode;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState<ChoiceSize[] | null>(null);
  const [available, setAvailable] = useState(0);
  const measuring = !stacked && !sizes;
  useLayoutEffect(() => {
    const element = grid.current;
    if (!element || stacked) return;
    const update = () => {
      // Not on screen yet, so there is nothing to measure.
      if (!element.clientWidth) return;
      setAvailable(element.clientWidth);
      if (!measuring) return;
      setSizes([...element.querySelectorAll<HTMLElement>("[data-choice]")].map(option => {
        const content = option.querySelector<HTMLElement>("[data-choice-content]");
        return { width: option.offsetWidth + 2, content: content?.offsetWidth ?? 0, picture: content?.dataset.choiceContent === "picture" };
      }));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [measuring, stacked]);
  // Letters that were still loading have another width.
  useEffect(() => {
    if (stacked || document.fonts?.status !== "loading") return;
    let active = true;
    void document.fonts.ready.then(() => { if (active) setSizes(null); });
    return () => { active = false; };
  }, [stacked]);
  const { columns, pictureScale, lastOnOwnRow } = sizes && !stacked
    ? chooseChoiceColumns(available, sizes) : { columns: 1, pictureScale: 1, lastOnOwnRow: false };
  const sideBySide = measuring || columns > 1;
  return <div ref={grid} role={several ? "group" : "radiogroup"}
    className={`question-test-choices${sideBySide ? " is-side-by-side" : ""}${measuring ? " is-measuring" : ""}${lastOnOwnRow ? " is-last-alone" : ""}`}
    style={{ gap: CHOICE_GAP, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    // Pictures are read from the quiz folder, so one can arrive after the first measuring.
    onLoadCapture={() => { if (!stacked) setSizes(null); }}>
    {children({ sideBySide, pictureScale })}
  </div>;
}
