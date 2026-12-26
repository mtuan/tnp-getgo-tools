import { useEffect, useRef, useState, type MutableRefObject, type Ref } from "react";
import { ImagePlus, Plus, Shapes, Sigma, Table } from "lucide-react";
import { ActionMenu } from "./ActionMenu";
import { UnicodeSymbolPicker } from "./UnicodeSymbolPicker";
import { MarkdownTableDialog } from "./MarkdownTableDialog";
import { LatexSourceDialog } from "./InlineLatex";
import { createInlineImageNode, createInlineSnippetNode, serializeInlineEditable } from "./QuestionPreview";
import { imageAssetLabel } from "../domain/image-asset-reference";
import type { MarkdownTable } from "./markdown-table-editor-model";
import en from "../localization/en.json";
import vi from "../localization/vi.json";

const blankTable = (): MarkdownTable => ({
  border: "", header: false, separators: ["---", "---", "---"],
  rows: Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => ({ text: "", rowSpan: 1, colSpan: 1 }))),
});

/** Serialized text of part of an inline field, to tell whether the caret is at a line boundary. */
function textBetween(field: HTMLElement, start: [Node, number] | null, end: [Node, number] | null): string {
  const range = document.createRange();
  range.selectNodeContents(field);
  if (start) range.setStart(...start);
  if (end) range.setEnd(...end);
  const holder = document.createElement("div");
  holder.append(range.cloneContents());
  return serializeInlineEditable(holder);
}

/**
 * The inline edit header's Insert menu: a symbol, a table or a LaTeX formula goes in at the caret of the
 * question text field last focused in this panel. With `chooseImage`, an image from the asset picker too.
 */
export function InlineInsertHeaderAction({ locale, chooseImage }: {
  locale: "en" | "vi";
  /** Opens the asset picker; it calls `apply` with the chosen image's reference. */
  chooseImage?: MutableRefObject<((apply: (reference: string) => void) => void) | null>;
}) {
  const copy = (locale === "vi" ? vi : en).inlineInsertMenu;
  const tableCopy = (locale === "vi" ? vi : en).markdownTableEditor;
  const latexCopy = (locale === "vi" ? vi : en).inlineLatexEditor;
  const anchor = useRef<HTMLSpanElement | null>(null);
  const caret = useRef<{ field: HTMLElement; range: Range } | null>(null);
  const openSymbols = useRef<(() => void) | null>(null);
  const [hasCaret, setHasCaret] = useState(false);
  const [dialog, setDialog] = useState<"table" | "latex" | null>(null);
  const capture = () => {
    const selection = window.getSelection();
    const node = selection?.anchorNode;
    const field = (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('[contenteditable="true"]');
    const panel = anchor.current?.closest('.input-answer-editor, .quiz-review-panel, .question-preview-panel');
    if (field && panel?.contains(field) && selection?.rangeCount) {
      caret.current = { field, range: selection.getRangeAt(0).cloneRange() };
      setHasCaret(true);
    }
  };
  useEffect(() => {
    document.addEventListener('selectionchange', capture);
    return () => document.removeEventListener('selectionchange', capture);
  }, []);
  const insert = (makeNode: (field: HTMLElement, range: Range) => Node, inputType: string, data: string | null) => {
    const target = caret.current;
    if (!target?.field.isConnected) return;
    const { field, range } = target;
    range.deleteContents();
    const node = makeNode(field, range);
    // An empty line holds only a placeholder <br>; the inserted content takes its place.
    const line = range.startContainer;
    const placeholder = line instanceof HTMLElement && line !== field && line.childNodes.length === 1
      && line.firstChild instanceof HTMLBRElement ? line.firstChild : undefined;
    range.insertNode(node);
    placeholder?.remove();
    range.setStartAfter(node); range.collapse(true);
    field.focus();
    const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(range);
    field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType, data }));
  };
  const insertSnippet = (kind: "table" | "latex", markdown: string) => insert((field, range) => {
    if (kind === "latex") return createInlineSnippetNode(kind, markdown);
    // A table is a block of its own: it starts and ends a line.
    const before = textBetween(field, null, [range.startContainer, range.startOffset]);
    const after = textBetween(field, [range.endContainer, range.endOffset], null);
    const lead = !before || before.endsWith("\n") ? "" : "\n";
    const trail = !after || after.startsWith("\n") ? "" : "\n";
    return createInlineSnippetNode(kind, `${lead}${markdown}${trail}`);
  }, "insertText", null);
  const disabledHint = hasCaret ? undefined : copy.needsCaret;
  return <span ref={anchor}>
    <UnicodeSymbolPicker onCapture={capture}
      onInsert={symbol => insert(() => document.createTextNode(symbol), 'insertText', symbol)}
      renderTrigger={props => {
        openSymbols.current = props.onClick;
        return <span ref={props.ref as Ref<HTMLSpanElement>} className="inline-insert-anchor">
          <ActionMenu compact label={copy.action} triggerIcon={<Plus size={16} />}
            onOpen={() => setHasCaret(Boolean(caret.current?.field.isConnected))} items={[
              { id: "symbol", label: copy.symbol, icon: Shapes, disabled: !hasCaret, description: disabledHint,
                onSelect: () => openSymbols.current?.() },
              { id: "table", label: copy.table, icon: Table, disabled: !hasCaret, description: disabledHint,
                onSelect: () => setDialog("table") },
              { id: "latex", label: copy.latex, icon: Sigma, disabled: !hasCaret, description: disabledHint,
                onSelect: () => setDialog("latex") },
              ...(chooseImage ? [{ id: "image", label: copy.image, icon: ImagePlus, disabled: !hasCaret, description: disabledHint,
                onSelect: () => chooseImage.current?.(reference => {
                  const label = (imageAssetLabel(reference) || (locale === "vi" ? "Hình" : "Figure")).replace(/[\[\]\r\n]/g, " ");
                  insert(() => createInlineImageNode(`![${label}](${reference})`), "insertText", null);
                }) }] : []),
            ]} />
        </span>;
      }} />
    {dialog === "table" && <MarkdownTableDialog copy={{ ...tableCopy, edit: tableCopy.insert }} initial={blankTable()}
      onClose={() => setDialog(null)} onSave={markdown => { setDialog(null); insertSnippet("table", markdown); }} />}
    {dialog === "latex" && <LatexSourceDialog token={{ latex: "", inline: true }} title={latexCopy.insert} locale={locale}
      onClose={() => setDialog(null)} onApply={markdown => { setDialog(null); insertSnippet("latex", markdown); }} />}
  </span>;
}
