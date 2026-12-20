import { useLayoutEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";

export interface PopoverTriggerProps {
  ref: Ref<HTMLButtonElement>;
  "aria-controls": string;
  "aria-expanded": boolean;
  "aria-haspopup": "dialog";
  onClick(): void;
  onKeyDown(event: KeyboardEvent<HTMLButtonElement>): void;
}

interface PopoverProps {
  label: string;
  trigger(props: PopoverTriggerProps): ReactNode;
  children: ReactNode | ((controls: { close(restoreFocus?: boolean): void }) => ReactNode);
  className?: string;
  width?: number;
  /**
   * Keeps the popover off an element instead of dropping it below the trigger: it sits above that element when there is
   * room, otherwise beside it (left first), top-aligned with it. Used to keep the content being previewed visible.
   */
  avoid?(trigger: HTMLElement): Element | null;
  /** Stays open on clicks outside; only the trigger, Escape or the content's own close() close it. */
  persistent?: boolean;
}

export function Popover({ label, trigger, children, className = "", width = 300, avoid, persistent = false }: PopoverProps) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 8, top: 8, bottom: 8, openUp: false });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const contentId = useId();

  const close = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) window.requestAnimationFrame(() => triggerRef.current?.focus());
  };

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const avoided = triggerRef.current && avoid?.(triggerRef.current)?.getBoundingClientRect();
      if (avoided) {
        const height = contentRef.current?.offsetHeight ?? 360;
        const alignedLeft = Math.max(8, Math.min(avoided.right - width, window.innerWidth - width - 8));
        if (avoided.top - 8 - height >= 8) {
          setPosition({ left: alignedLeft, top: 8, bottom: window.innerHeight - avoided.top + 8, openUp: true });
          return;
        }
        const top = Math.max(8, Math.min(avoided.top, window.innerHeight - height - 8));
        const left = avoided.left - width - 8 >= 8 ? avoided.left - width - 8
          : avoided.right + width + 8 <= window.innerWidth - 8 ? avoided.right + 8 : alignedLeft;
        setPosition({ left, top, bottom: 8, openUp: false });
        return;
      }
      const openUp = window.innerHeight - rect.bottom < 360 && rect.top > 360;
      setPosition({
        left: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)),
        top: rect.bottom + 8,
        bottom: window.innerHeight - rect.top + 8,
        openUp,
      });
    };
    const closeOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      // A popover opened from inside this one (e.g. the symbol picker) is portaled elsewhere; clicks there keep this open.
      const other = target instanceof Element ? target.closest(".ui-popover") : null;
      const nested = Boolean(other && contentRef.current && other !== contentRef.current
        && contentRef.current.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING);
      if (!persistent && !nested && !triggerRef.current?.contains(target) && !contentRef.current?.contains(target)) close();
    };
    place();
    const focusFrame = window.requestAnimationFrame(() => {
      const content = contentRef.current;
      if (!content || content.contains(document.activeElement)) return;
      const control = content.querySelector<HTMLElement>(
        "textarea[autofocus]:not([disabled]), input[autofocus]:not([disabled]), select[autofocus]:not([disabled]), button[autofocus]:not([disabled])",
      );
      (control ?? content).focus();
    });
    document.addEventListener("mousedown", closeOutside);
    window.addEventListener("resize", place);
    document.addEventListener("scroll", place, true);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener("mousedown", closeOutside);
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", place, true);
    };
  }, [open, width, avoid, persistent]);

  const triggerProps: PopoverTriggerProps = {
    ref: triggerRef,
    "aria-controls": contentId,
    "aria-expanded": open,
    "aria-haspopup": "dialog",
    onClick: () => setOpen(current => !current),
    onKeyDown: event => {
      if (event.key !== "ArrowDown") return;
      event.preventDefault();
      setOpen(true);
    },
  };

  return <>
    {trigger(triggerProps)}
    {open && createPortal(<div
      id={contentId}
      ref={contentRef}
      className={`ui-popover ${className}`.trim()}
      style={{ left: position.left, width, top: position.openUp ? "auto" : position.top, bottom: position.openUp ? position.bottom : "auto" }}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={event => {
        if (event.key === "Escape") {
          event.preventDefault();
          // Close only the innermost popover; React bubbles portal events to the popover that rendered it.
          event.stopPropagation();
          close(true);
        }
      }}
    >{typeof children === "function" ? children({ close }) : children}</div>, document.body)}
  </>;
}
