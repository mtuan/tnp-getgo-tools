import { useLayoutEffect, useRef } from "react";

const readText = (element: HTMLElement) => (element.textContent ?? "").replace(/\s+/gu, " ").trim();

/** A short one-line value edited in place: it looks exactly like the text it replaces. */
export function InlineAnswerText({ value, label, onChange, onBlur }: {
  value: string;
  label: string;
  onChange(value: string): void;
  onBlur?(): void;
}) {
  const element = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (element.current && document.activeElement !== element.current && element.current.textContent !== value)
      element.current.textContent = value;
  });
  return <span
    ref={element}
    className="question-preview-inline-answer"
    contentEditable="plaintext-only"
    suppressContentEditableWarning
    role="textbox"
    aria-label={label}
    spellCheck={false}
    onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }}
    onInput={event => {
      const text = readText(event.currentTarget);
      // Chromium leaves a line break behind when everything is deleted.
      if (!text && !event.currentTarget.textContent) event.currentTarget.replaceChildren();
      onChange(text);
    }}
    onBlur={event => { event.currentTarget.textContent = readText(event.currentTarget); onBlur?.(); }}
  />;
}
