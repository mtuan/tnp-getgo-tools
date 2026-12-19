import { useEffect, useRef } from "react";
import { UnicodeSymbolPicker } from "./UnicodeSymbolPicker";

export function InlineSymbolHeaderAction() {
  const anchor = useRef<HTMLSpanElement>(null);
  const caret = useRef<{ field: HTMLElement; range: Range } | null>(null);
  const capture = () => {
    const selection = window.getSelection();
    const node = selection?.anchorNode;
    const field = (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('[contenteditable="true"]');
    const panel = anchor.current?.closest('.quiz-review-panel, .question-preview-panel');
    if (field && panel?.contains(field) && selection?.rangeCount)
      caret.current = { field, range: selection.getRangeAt(0).cloneRange() };
  };
  useEffect(() => {
    document.addEventListener('selectionchange', capture);
    return () => document.removeEventListener('selectionchange', capture);
  }, []);
  return <span ref={anchor}><UnicodeSymbolPicker onCapture={capture} onInsert={symbol => {
    const target = caret.current;
    if (!target?.field.isConnected) return;
    const { field, range } = target;
    range.deleteContents(); const node = document.createTextNode(symbol); range.insertNode(node);
    range.setStartAfter(node); range.collapse(true);
    field.focus(); const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(range);
    field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: symbol }));
  }} /></span>;
}
