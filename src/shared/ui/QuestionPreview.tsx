import { acceptedAnswers, answerPrompt, answerText, checkAnswer, groupedAnswers, hasTimePeriod, inputAnswerText, isItemAnswer, isPickAnswer, localizedInputText, questionLabelledAnswers, resolveQuizAnswerInputType, timeAnswerText, type IQuizInputOption, type QuizTimeFormat } from "@tnp/getgo-logics/domain";
import { imagesOutsideText, inlineImageSizing } from "@tnp/getgo-logics/runtime";
import { inlineImageAssetReferences } from "../domain/inline-image-asset";
import { normalizeChoiceMarkdown } from "../domain/choice-markdown";
import { Component, memo, createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ErrorInfo, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Asterisk, Check, CheckCircle2, ImageMinus, ImagePlus, Images, Languages, ListChecks, Pencil, RotateCcw, SlidersHorizontal, Tag, Type } from "lucide-react";
import {
  formatAuthoringChoice,
  type RuntimeQuestion,
} from "../../features/quiz-editor/components/question-service";
import { mathTextSourceRanges, QuizValueSerializer } from "@tnp/getgo-logics/quiz-builder";
import { choiceDisplayValue, displayQuestionValue, secondChoiceText } from "../../features/quiz-editor/domain/question-value-display";
import { MathText } from "./MathText";
import { InlineMarkdownTable } from "./InlineMarkdownTable";
import { InlineLatex } from "./InlineLatex";
import { markdownTableRanges } from "./markdown-table-editor-model";
import { localizedPreviewText } from "./question-preview-language";
import type { GenerationPerformance } from "../../features/quiz-editor/domain/generation-performance";
import { imageAssetLabel, imageAssetPath, parseImageAssetReference } from "../domain/image-asset-reference";
import { Button } from "./Button";
import { InlineAnswerText } from "./InlineAnswerText";
import { TableActionButton } from "./TableActionButton";
import { AccordionSection } from "./Accordion";
import { ActionMenu } from "./ActionMenu";
import { imageAnswerPreviewValue } from "../../features/quiz-editor/domain/question-image-answer";
import { questionTestPayload } from "../../features/quiz-editor/components/question-test-payload";
import { renderedTextMatches } from "../../features/quiz-editor/domain/question-comparison";
import en from "../localization/en.json";
import vi from "../localization/vi.json";

export type { RuntimeQuestion } from "../../features/quiz-editor/components/question-service";

export const questionText = displayQuestionValue;

export type QuestionPreviewEditor = {
  labels: {
    englishQuestion: string;
    vietnameseQuestion: string;
    englishExplanation: string;
    vietnameseExplanation: string;
    choiceLabel: string;
    choiceActions: string;
    imageActions: string;
    addImage: string;
    setCorrectChoice: string;
    addCorrectChoice: string;
    removeCorrectChoice: string;
    setOtherChoice: string;
    clearOtherChoice: string;
    chooseImage: string;
    changeChoiceToValue: string;
    vietnameseChoiceLabel?: string;
    addVietnameseChoice?: string;
    removeVietnameseChoice?: string;
    deleteImage: string;
    editImageLabel: string;
    insertInlineImage?: string;
    imageProperties?: string;
    resetImageSize?: string;
  };
  onQuestionTextChange(language: "en" | "vi", value: string): void;
  onExplanationChange(language: "en" | "vi", value: string): void;
  onChoiceChange(label: string, value: string): void;
  /** The Vietnamese text of an option; undefined removes it, so the option reads the same in both languages. */
  onVietnameseChoiceChange?(label: string, value: string | undefined): void;
  onSetCorrectChoice(label: string): void;
  /** Adds an option to the correct ones, or takes it out, for a question with several correct options. */
  onToggleCorrectChoice(label: string): void;
  /** Edits a typed answer; `partIndex` is set for one part of a multiple-input answer. Read-only when missing. */
  onCorrectAnswerChange?(value: string | string[], partIndex?: number): void;
  /** The whole typed answer in the answer notation, edited as one text. Its box stays the same until the typing ends. */
  writtenAnswer?: { value: string; note: string; onChange(value: string): void; onBlur(): void };
  /** Opens the editor for a typed answer's inputs: labels, units, input types and lists. */
  onEditAnswer?(): void;
  onSetOtherChoice(label: string | undefined): void;
  onChooseChoiceImage(label: string): void;
  onChooseQuestionImage(index: number): void;
  onDeleteQuestionImage(index: number): void;
  onEditQuestionImageLabel?(index: number): void;
  onEditImageProperties?(target: { kind: "question"; index: number } | { kind: "explanation"; index: number } | { kind: "choice"; label: string } | { kind: "inline"; reference: string }): void;
  /** Puts an image back to the size the import gave it. */
  onResetImageSize?(target: Parameters<NonNullable<QuestionPreviewEditor["onEditImageProperties"]>>[0]): void;
  onAddQuestionImage(): void;
  onChooseExplanationImage?(index: number): void;
  onDeleteExplanationImage?(index: number): void;
  onEditExplanationImageLabel?(index: number): void;
  onAddExplanationImage?(): void;
  /** Opens the image picker for an inline image; `apply` receives the chosen reference. */
  onChooseInlineImage?(apply: (reference: string) => void): void;
  canEditChoice?(label: string, value: unknown): boolean;
  allowChoiceStateChanges?: boolean;
  allowImageCollectionChanges?: boolean;
  allowImageDeletion?: boolean;
};

/** What an inline image's own menu needs. */
export type InlineImageEditor = Pick<QuestionPreviewEditor, "labels" | "onChooseInlineImage" | "onEditImageProperties" | "onResetImageSize">;

const INLINE_IMAGE_MARKDOWN = /!\[([^\]\r\n]*)\]\(((?:asset:|data:image\/)[^\s)]+)\)/g;
const INLINE_IMAGE_CLASS = "question-preview-inline-image";
const INLINE_TABLE_CLASS = "question-preview-inline-table-slot";
const INLINE_LATEX_CLASS = "question-preview-inline-latex-slot";
const INLINE_MATH_MARKER = /(\uE000math-\d+\uE001)/g;

/** A non-editable chip that stands for one `![label](reference)` inside editable text. */
export function createInlineImageNode(markdown: string): HTMLSpanElement {
  const node = document.createElement("span");
  node.className = INLINE_IMAGE_CLASS;
  node.contentEditable = "false";
  node.dataset.markdown = markdown;
  return node;
}

/** A non-editable chip for a table or LaTeX formula inserted into editable text; it renders like a loaded one. */
export function createInlineSnippetNode(kind: "table" | "latex", markdown: string): HTMLSpanElement {
  const node = document.createElement("span");
  node.className = kind === "table" ? INLINE_TABLE_CLASS : INLINE_LATEX_CLASS;
  node.contentEditable = "false";
  node.dataset.markdown = markdown;
  return node;
}

// Markdown escapes such as "\+" (kept so a leading "+" isn't read as a list) show as the
// plain character but are saved with their backslash. Math delimiters like "\(" are not escapes.
const MARKDOWN_ESCAPE = /\\([+\-*#_`!>|~.])/g;

function appendEscapedText(parent: Node, text: string) {
  let last = 0;
  for (const match of text.matchAll(MARKDOWN_ESCAPE)) {
    if (match.index! > last) parent.appendChild(document.createTextNode(text.slice(last, match.index)));
    const node = document.createElement("span");
    node.className = "question-preview-inline-escape";
    node.contentEditable = "false";
    node.dataset.markdown = match[0];
    node.textContent = match[1]!;
    parent.appendChild(node);
    last = match.index! + match[0].length;
  }
  if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
}

function appendInlineText(parent: Node, text: string) {
  let last = 0;
  for (const match of text.matchAll(INLINE_IMAGE_MARKDOWN)) {
    if (match.index! > last) appendEscapedText(parent, text.slice(last, match.index));
    parent.appendChild(createInlineImageNode(match[0]));
    last = match.index! + match[0].length;
  }
  if (last < text.length) appendEscapedText(parent, text.slice(last));
}

function setInlineEditableValue(
  element: HTMLDivElement, value: string, spacedLines: boolean, tables: ReturnType<typeof markdownTableRanges>,
  formulas: ReturnType<typeof mathTextSourceRanges>,
) {
  element.replaceChildren();
  const snippets = new Map<string, string>();
  const tableSnippets = tables.map((range, index) => {
    // Store the Markdown boundary on the table without rendering empty editable rows around it.
    const previous = tables[index - 1];
    const followsTable = previous && !value.slice(previous.end, range.start).trim();
    const before = followsTable ? "" : value.slice(0, range.start).match(/(?:\r?\n[ \t]*)+$/)?.[0] ?? "";
    const after = value.slice(range.end).match(/^(?:[ \t]*\r?\n)+/)?.[0] ?? "";
    return {
      start: range.start - before.replace(/^\r?\n/, "").length,
      end: range.end + after.replace(/\r?\n$/, "").length,
      marker: `\uE000table-${index}\uE001`,
    };
  });
  const mathSnippets = formulas
    .filter(formula => !tableSnippets.some(table => formula.start < table.end && formula.end > table.start))
    .map(({ start, end }, index) => ({ start, end, marker: `\uE000math-${index}\uE001` }));
  let editable = value;
  for (const { start, end, marker } of [...tableSnippets, ...mathSnippets].sort((left, right) => right.start - left.start)) {
    snippets.set(marker, value.slice(start, end));
    editable = editable.slice(0, start) + marker + editable.slice(end);
  }
  const appendSnippet = (parent: Node, markdown: string, className: string) => {
    const node = document.createElement("span");
    node.className = className;
    node.contentEditable = "false";
    node.dataset.markdown = markdown;
    parent.appendChild(node);
  };
  const appendLine = (parent: Node, line: string) => {
    const table = snippets.get(line.trim());
    if (table !== undefined && line.trim().startsWith("\uE000table-"))
      return appendSnippet(parent, table, INLINE_TABLE_CLASS);
    for (const part of line.split(INLINE_MATH_MARKER)) {
      const formula = snippets.get(part);
      if (formula !== undefined) appendSnippet(parent, formula, INLINE_LATEX_CLASS);
      else appendInlineText(parent, part);
    }
  };
  const lines = editable.split(/\r?\n/);
  if (!spacedLines || lines.length === 1) {
    lines.forEach((line, index) => {
      if (index) element.appendChild(document.createElement("br"));
      appendLine(element, line);
    });
    return;
  }
  const [firstLine, ...remainingLines] = lines;
  appendLine(element, firstLine ?? "");
  remainingLines.forEach(line => {
    const lineElement = document.createElement("div");
    if (line) appendLine(lineElement, line);
    else lineElement.append(document.createElement("br"));
    element.append(lineElement);
  });
}

/** Reads editable text back to Markdown, turning image chips into `![label](reference)`. */
export function serializeInlineEditable(element: HTMLElement): string {
  let out = "";
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) { out += node.nodeValue ?? ""; return; }
    if (!(node instanceof HTMLElement)) return;
    if (node.dataset.markdown !== undefined) { out += node.dataset.markdown; return; }
    if (node.tagName === "BR") {
      // A lone <br> inside an otherwise empty line <div> is only a placeholder.
      if (!(node.parentElement !== element && node.parentElement?.childNodes.length === 1)) out += "\n";
      return;
    }
    let previous: ChildNode | undefined;
    for (const child of node.childNodes) {
      // Empty block rows still contribute a boundary. Chromium uses them
      // for blank lines created with Enter in a contenteditable field.
      const previousBlock = previous instanceof HTMLElement && /^(DIV|P)$/.test(previous.tagName);
      const currentBlock = child instanceof HTMLElement && /^(DIV|P)$/.test(child.tagName);
      if (previousBlock || (previous && currentBlock && !out.endsWith("\n"))) out += "\n";
      walk(child);
      previous = child;
    }
  };
  walk(element);
  return out;
}

type QuestionTextCaret = {
  language: "en" | "vi";
  element: HTMLDivElement;
  range: Range;
};

type InlinePreviewChip = { node: HTMLSpanElement; markdown: string };

function InlineEditableText({ value, label, locale = "en", className = "", spacedLines = false, onChange, onCaret, renderAssetImage, renderInlineImage }: {
  value: string;
  label: string;
  locale?: "en" | "vi";
  className?: string;
  spacedLines?: boolean;
  onChange(value: string): void;
  onCaret?(element: HTMLDivElement, range: Range): void;
  renderAssetImage?: (reference: string, alt: string) => ReactNode;
  /** Renders an inline image chip; `update(null)` removes it, `update(markdown)` replaces it. */
  renderInlineImage?: (reference: string, alt: string, update: (markdown: string | null) => void) => ReactNode;
}) {
  const element = useRef<HTMLDivElement>(null);
  const [chips, setChips] = useState<InlinePreviewChip[]>([]);
  const tables = useMemo(() => value.includes("|") ? markdownTableRanges(value) : [], [value]);
  const formulas = useMemo(() => mathTextSourceRanges(value), [value]);
  const refreshChips = () => {
    const nodes = element.current ? Array.from(element.current.querySelectorAll<HTMLSpanElement>(`.${INLINE_IMAGE_CLASS}, .${INLINE_TABLE_CLASS}, .${INLINE_LATEX_CLASS}`)) : [];
    setChips(current => current.length === nodes.length && current.every((chip, index) => chip.node === nodes[index] && chip.markdown === nodes[index]!.dataset.markdown)
      ? current : nodes.map(node => ({ node, markdown: node.dataset.markdown ?? "" })));
  };
  const emitChange = () => {
    if (!element.current) return;
    refreshChips();
    onChange(serializeInlineEditable(element.current));
  };
  const preserveSelectionOnMouseUp = useRef(false);
  const rememberCaret = (field: HTMLDivElement) => {
    const selection = window.getSelection();
    if (!onCaret || !selection?.focusNode || !field.contains(selection.focusNode)) return;
    const caret = document.createRange();
    caret.setStart(selection.focusNode, selection.focusOffset);
    caret.collapse(true);
    onCaret(field, caret);
  };
  useLayoutEffect(() => {
    if (!element.current) return;
    if (document.activeElement !== element.current && serializeInlineEditable(element.current) !== value)
      setInlineEditableValue(element.current, value, spacedLines, tables, formulas);
    refreshChips();
  });
  const classes = `question-preview-inline-editable${spacedLines ? " is-spaced-lines" : ""} ${className}`.trim();
  return <div
    ref={element}
    className={classes}
    contentEditable
    suppressContentEditableWarning
    role="textbox"
    aria-label={label}
    aria-multiline="true"
    data-placeholder={label}
    onPointerDown={(event) => {
      if (!event.currentTarget.contains(event.target as Node)) return;
      preserveSelectionOnMouseUp.current = document.activeElement !== event.currentTarget;
    }}
    onFocus={(event) => {
      if (event.target !== event.currentTarget) return;
      if (onCaret && preserveSelectionOnMouseUp.current) return;
      const selection = window.getSelection();
      if (!selection) return;
      const range = document.createRange();
      range.selectNodeContents(event.currentTarget);
      selection.removeAllRanges();
      selection.addRange(range);
      rememberCaret(event.currentTarget);
    }}
    onMouseUp={(event) => {
      if (!event.currentTarget.contains(event.target as Node)) return;
      if (!onCaret && preserveSelectionOnMouseUp.current) event.preventDefault();
      preserveSelectionOnMouseUp.current = false;
      rememberCaret(event.currentTarget);
    }}
    onKeyUp={(event) => {
      if (event.currentTarget.contains(event.target as Node)) rememberCaret(event.currentTarget);
    }}
    onBlur={(event) => {
      if (event.target !== event.currentTarget) return;
      rememberCaret(event.currentTarget);
      preserveSelectionOnMouseUp.current = false;
    }}
    onInput={(event) => {
      if (!event.currentTarget.contains(event.target as Node)) return;
      rememberCaret(event.currentTarget);
      emitChange();
    }}
  >{chips.map((chip, index) => {
    if (chip.node.classList.contains(INLINE_TABLE_CLASS))
      return createPortal(<InlineMarkdownTable markdown={chip.markdown.trim()} locale={locale} renderAssetImage={renderAssetImage}
        onSave={markdown => {
          chip.node.dataset.markdown = chip.markdown.replace(chip.markdown.trim(), () => markdown);
          emitChange();
        }}
        onDelete={() => {
          // The table owned a line: keep one line break when text sat on both sides of it.
          const between = /^\s*\n/.test(chip.markdown) && /\n\s*$/.test(chip.markdown);
          if (between) chip.node.replaceWith(document.createElement("br"));
          else chip.node.remove();
          emitChange();
        }} />, chip.node, `table-${index}-${chip.markdown}`);
    if (chip.node.classList.contains(INLINE_LATEX_CLASS))
      return createPortal(<InlineLatex markdown={chip.markdown} locale={locale}
        onSave={markdown => { chip.node.dataset.markdown = markdown; emitChange(); }}
        onDelete={() => { chip.node.remove(); emitChange(); }} />, chip.node, `latex-${index}-${chip.markdown}`);
    const match = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(chip.markdown);
    if (!match) return null;
    const [, alt = "", reference = ""] = match;
    const update = (markdown: string | null) => {
      if (markdown === null) chip.node.remove();
      else chip.node.dataset.markdown = markdown;
      emitChange();
    };
    return createPortal(renderInlineImage
      ? renderInlineImage(reference, alt, update)
      : renderAssetImage?.(reference, alt) ?? null, chip.node, `${index}-${chip.markdown}`);
  })}</div>;
}

function InlineImageChipContent({ manifestPath, reference, alt, editor, update }: {
  manifestPath: string;
  reference: string;
  alt: string;
  editor: InlineImageEditor;
  update(markdown: string | null): void;
}) {
  const asset = reference.startsWith("asset:");
  return <>
    <PreviewAsset manifestPath={manifestPath} value={reference} alt={alt} inline />
    <ActionMenu
      iconOnly
      variant="icon"
      color="neutral"
      label={editor.labels.imageActions.replace("{number}", "").trim()}
      triggerTabIndex={-1}
      buttonClassName="question-preview-image-menu"
      items={[
        ...(editor.onChooseInlineImage ? [{ id: "choose-image", label: editor.labels.chooseImage, icon: Images,
          onSelect: () => editor.onChooseInlineImage?.((next) => update(`![${alt}](${next})`)) }] : []),
        ...(editor.onEditImageProperties && editor.labels.imageProperties && asset
          ? [{ id: "image-properties", label: editor.labels.imageProperties, icon: SlidersHorizontal, onSelect: () => editor.onEditImageProperties?.({ kind: "inline", reference }) }]
          : []),
        ...(editor.onResetImageSize && editor.labels.resetImageSize && asset
          ? [{ id: "reset-image-size", label: editor.labels.resetImageSize, icon: RotateCcw, onSelect: () => editor.onResetImageSize?.({ kind: "inline", reference }) }]
          : []),
        { id: "delete-image", label: editor.labels.deleteImage, icon: ImageMinus, onSelect: () => update(null) } as const,
      ]}
    />
  </>;
}

/** A one-line Markdown field for forms: formulas and images show in place, as in the question text. */
export function InlineMarkdownField({ value, label, locale, manifestPath, editor, onChange }: {
  value: string;
  label: string;
  locale: "en" | "vi";
  manifestPath: string;
  editor: InlineImageEditor;
  onChange(value: string): void;
}) {
  return <div className="inline-markdown-field" onKeyDownCapture={event => {
    if (event.key === "Enter" && event.target instanceof HTMLElement && event.target.isContentEditable) event.preventDefault();
  }}>
    <InlineEditableText locale={locale} value={value} label={label} onChange={next => onChange(next.replace(/\s*\n\s*/g, " "))}
      renderAssetImage={(reference, alt) => <PreviewAsset manifestPath={manifestPath} value={reference} alt={alt} inline />}
      renderInlineImage={(reference, alt, update) => <InlineImageChipContent manifestPath={manifestPath} reference={reference} alt={alt} editor={editor} update={update} />} />
  </div>;
}

function LocalizedPreviewText({
  textEn,
  textVn,
  supportedLanguages,
  locale = "en",
  editor,
  manifestPath,
  onQuestionCaret,
}: {
  textEn: unknown;
  textVn: unknown;
  supportedLanguages: Array<"en" | "vi">;
  locale?: "en" | "vi";
  editor?: QuestionPreviewEditor;
  manifestPath: string;
  onQuestionCaret?(caret: QuestionTextCaret): void;
}) {
  if (editor) return <>
    {supportedLanguages.includes("en") && <InlineEditableText locale={locale} spacedLines value={questionText(textEn)} label={editor.labels.englishQuestion} onChange={(value) => editor.onQuestionTextChange("en", value)} onCaret={onQuestionCaret ? (element, range) => onQuestionCaret({ language: "en", element, range }) : undefined} renderAssetImage={(reference, alt) => <PreviewAsset manifestPath={manifestPath} value={reference} alt={alt} inline />} renderInlineImage={(reference, alt, update) => <InlineImageChipContent manifestPath={manifestPath} reference={reference} alt={alt} editor={editor} update={update} />} />}
    {supportedLanguages.includes("vi") && <InlineEditableText locale={locale} spacedLines className="question-preview-translation" value={questionText(textVn)} label={editor.labels.vietnameseQuestion} onChange={(value) => editor.onQuestionTextChange("vi", value)} onCaret={onQuestionCaret ? (element, range) => onQuestionCaret({ language: "vi", element, range }) : undefined} renderAssetImage={(reference, alt) => <PreviewAsset manifestPath={manifestPath} value={reference} alt={alt} inline />} renderInlineImage={(reference, alt, update) => <InlineImageChipContent manifestPath={manifestPath} reference={reference} alt={alt} editor={editor} update={update} />} />}
  </>;
  const text = localizedPreviewText(textEn, textVn, supportedLanguages);
  if (!text.primary) return null;
  const renderAssetImage = (value: string, alt: string) => <PreviewAsset manifestPath={manifestPath} value={value} alt={alt} inline />;
  return (
    <>
      <div><MathText value={text.primary} markdown spacedLines renderAssetImage={renderAssetImage} /></div>
      {text.secondary && (
        <div className="question-preview-translation">
          <MathText value={text.secondary} markdown spacedLines renderAssetImage={renderAssetImage} />
        </div>
      )}
    </>
  );
}

/**
 * Where `asset:` images come from when they are not files of a local quiz (the Firebase preview downloads them).
 * Returns a data URI, or null when the image is unknown. Without a provider, images are read from the quiz folder.
 */
export const QuestionAssetSourceContext = createContext<((reference: string) => Promise<string | null>) | null>(null);

export function PreviewAsset({
  manifestPath,
  value,
  alt,
  onClick,
  actionLabel,
  inline = false,
  overlay,
}: {
  manifestPath: string;
  value: string;
  alt: string;
  onClick?: () => void;
  actionLabel?: string;
  inline?: boolean;
  /** Rendered inside the image's own box, e.g. a menu pinned to its corner. */
  overlay?: ReactNode;
}) {
  const [source, setSource] = useState(
    value.startsWith("data:image/") ? value : "",
  );
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [sourceRevision, setSourceRevision] = useState(0);
  const [renderedSize, setRenderedSize] = useState<{ width: number; height: number } | null>(null);
  const metadata = parseImageAssetReference(value);
  const assetSource = useContext(QuestionAssetSourceContext);
  useEffect(() => {
    let active = true;
    const assetUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{
        manifestPath?: unknown;
        reference?: unknown;
        preview?: unknown;
      }>).detail;
      if (
        detail?.manifestPath === manifestPath &&
        detail.reference === value &&
        typeof detail.preview === "string"
      ) {
        setFailed(false);
        setLoaded(false);
        setRenderedSize(null);
        setSource(detail.preview);
        // Replacing an asset with the same image produces the same data URL.
        // Remount the image so its load event fires again after resetting the
        // loading state instead of leaving the preview spinner visible.
        setSourceRevision((current) => current + 1);
      }
    };
    window.addEventListener("getgo:quiz-asset-updated", assetUpdated);
    setFailed(false);
    setLoaded(false);
    setRenderedSize(null);
    if (value.startsWith("data:image/")) {
      setSource(value);
      setSourceRevision((current) => current + 1);
      return () => {
        active = false;
        window.removeEventListener("getgo:quiz-asset-updated", assetUpdated);
      };
    }
    setSource("");
    if (import.meta.env.DEV && inline)
      console.info(`[GetGo Tools][Question review] loading inline asset ${JSON.stringify({ quiz: manifestPath, asset: value })}`);
    void (assetSource ? assetSource(value) : window.getgo.readQuizAsset(manifestPath, value))
      .then((result) => {
        if (!active) return;
        if (!result) {
          setFailed(true);
          return;
        }
        setSource(result);
        // A cached asset may resolve to the same URL before React clears the
        // previous image. Give the new request its own load event.
        setSourceRevision((current) => current + 1);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      window.removeEventListener("getgo:quiz-asset-updated", assetUpdated);
    };
  }, [inline, manifestPath, value, assetSource]);
  if (failed)
    return (
      <span className="question-preview-asset-error">
        Could not load {value}
      </span>
    );
  const displaySize = metadata?.width && metadata?.height && !metadata.originalSize && !metadata.scale
    ? metadata : renderedSize ?? metadata;
  const explicitSizing = inline || metadata?.customSize || metadata?.originalSize || metadata?.scale;
  const widthFromHeight = explicitSizing && !metadata?.width && metadata?.height && renderedSize?.height
    ? metadata.height * renderedSize.width / renderedSize.height
    : undefined;
  const scaledWidth = metadata?.scale && renderedSize ? metadata.scale * renderedSize.width : undefined;
  const widths = [explicitSizing ? metadata?.width : undefined, widthFromHeight, scaledWidth]
    .filter((width): width is number => width !== undefined);
  const requestedWidth = widths.length ? Math.min(...widths) : undefined;
  const style: CSSProperties | undefined = !inline && displaySize?.width && displaySize.height
    ? { width: `min(100%, ${requestedWidth ?? displaySize.width}px)`, aspectRatio: `${displaySize.width} / ${displaySize.height}`,
        minWidth: 0, minHeight: 0,
        // For a place that limits the height: the width follows from it.
        ...{ "--asset-width": `${requestedWidth ?? displaySize.width}px`, "--asset-ratio": displaySize.width / displaySize.height } }
    : undefined;
  // Inside text, the size comes from the rule shared with the web: capped to the line unless the reference sets one.
  const inlineSize = inline ? inlineImageSizing(value, renderedSize ?? undefined) : undefined;
  const imageStyle: CSSProperties | undefined = inlineSize
    ? inlineSize.maxHeightEm ? { maxHeight: `${inlineSize.maxHeightEm}em` }
      : { width: inlineSize.width, maxHeight: "none", ...(inlineSize.aspectRatio ? { aspectRatio: inlineSize.aspectRatio, objectFit: "fill" as const } : {}) }
    : !inline && style && displaySize ? { width: "100%", height: "auto",
        aspectRatio: `${displaySize.width} / ${displaySize.height}`, objectFit: "fill", maxHeight: "none" } : undefined;
  const content = <>
    {source && <img
      key={sourceRevision}
      src={source}
      alt={alt}
      style={imageStyle}
      className={loaded ? "is-loaded" : ""}
      onError={() => setFailed(true)}
      onLoad={(event) => {
        setRenderedSize({
          width: event.currentTarget.naturalWidth,
          height: event.currentTarget.naturalHeight,
        });
        setLoaded(true);
      }}
    />}
    {(!source || !loaded) && <span className="mini-spinner" aria-label={`Loading ${alt}`} />}
    {overlay}
  </>;
  return onClick ? (
    <button
      type="button"
      className="question-preview-asset question-preview-selectable-image"
      style={style}
      aria-label={actionLabel}
      title={actionLabel}
      onClick={onClick}
    >
      {content}
    </button>
  ) : (
    <span className={inline ? "question-preview-asset is-inline" : "question-preview-asset"} style={style}>{content}</span>
  );
}

export function PreviewValue({
  manifestPath,
  value,
  alt,
  onImageClick,
  imageActionLabel,
  overlay,
}: {
  manifestPath: string;
  value: unknown;
  alt: string;
  onImageClick?: (value: string) => void;
  imageActionLabel?: string;
  overlay?: ReactNode;
}) {
  if (Array.isArray(value))
    return (
      <>
        {value.map((item, index) => (
          <PreviewValue
            key={index}
            manifestPath={manifestPath}
            value={item}
            alt={alt}
            onImageClick={onImageClick}
            imageActionLabel={imageActionLabel}
          />
        ))}
      </>
    );
  if (
    typeof value === "string" &&
    (value.startsWith("asset:") || value.startsWith("data:image/"))
  ) {
    return <PreviewAsset
      manifestPath={manifestPath}
      value={value}
      alt={alt}
      onClick={onImageClick && value.startsWith("asset:") ? () => onImageClick(value) : undefined}
      actionLabel={imageActionLabel}
      overlay={overlay}
    />;
  }
  return <MathText value={questionText(value)} markdown renderAssetImage={(reference, imageAlt) =>
    <PreviewAsset manifestPath={manifestPath} value={reference} alt={imageAlt || alt} inline
      onClick={onImageClick ? () => onImageClick(reference) : undefined} actionLabel={imageActionLabel} />
  } />;
}

type EditableGalleryItem = { image: unknown; index: number; inline: boolean };

function EditableImageGallery({ items, editor, manifestPath, altPrefix, onImageClick, imageActionLabel, canInsertInline, onChoose, onProperties, onResetSize, onInsertInline, onEditLabel, onDelete, onAdd }: {
  items: EditableGalleryItem[];
  editor?: QuestionPreviewEditor;
  manifestPath: string;
  altPrefix: string;
  onImageClick?: (value: string) => void;
  imageActionLabel?: string;
  canInsertInline: boolean;
  onChoose?(index: number): void;
  onProperties?(item: EditableGalleryItem & { image: string }): void;
  onResetSize?(item: EditableGalleryItem & { image: string }): void;
  onInsertInline?(reference: string): void;
  onEditLabel?(index: number): void;
  onDelete?(index: number): void;
  onAdd?(): void;
}) {
  return <div className="question-preview-images">
    {items.map((item, position) => {
      const { image, index, inline } = item;
      const asset = typeof image === "string" && image.startsWith("asset:") ? image : null;
      return <div className="question-preview-image" key={`${String(image)}-${position}`}>
        {(() => {
          const menu = editor ? <ActionMenu
          iconOnly
          variant="icon"
          color="neutral"
          label={editor.labels.imageActions.replace("{number}", String(position + 1))}
          triggerTabIndex={-1}
          buttonClassName="question-preview-image-menu"
          items={[
            ...(!inline && onChoose ? [{ id: "choose-image", label: editor.labels.chooseImage, icon: Images, onSelect: () => onChoose(index) }] : []),
            ...(onProperties && editor.labels.imageProperties && asset
              ? [{ id: "image-properties", label: editor.labels.imageProperties, icon: SlidersHorizontal, onSelect: () => onProperties({ ...item, image: asset }) }]
              : []),
            ...(onResetSize && editor.labels.resetImageSize && asset
              ? [{ id: "reset-image-size", label: editor.labels.resetImageSize, icon: RotateCcw, onSelect: () => onResetSize({ ...item, image: asset }) }]
              : []),
            ...(!inline && onInsertInline && editor.labels.insertInlineImage && asset
              ? [{ id: "insert-inline-image", label: editor.labels.insertInlineImage, icon: ImagePlus, disabled: !canInsertInline, onSelect: () => onInsertInline(asset) }]
              : []),
            ...(!inline && onEditLabel && asset ? [{ id: "edit-label", label: editor.labels.editImageLabel, icon: Tag, onSelect: () => onEditLabel(index) }] : []),
            ...(!inline && onDelete ? [{ id: "delete-image", label: editor.labels.deleteImage, icon: ImageMinus, onSelect: () => onDelete(index) } as const] : []),
          ]}
        /> : null;
          // Pin the menu inside the image's own box (not the row), unless the image is itself a button.
          const directImage = !onImageClick && typeof image === "string" && (image.startsWith("asset:") || image.startsWith("data:image/"));
          return <>
            <PreviewValue manifestPath={manifestPath} value={image} alt={`${altPrefix} ${position + 1}`}
              onImageClick={onImageClick} imageActionLabel={imageActionLabel} overlay={directImage ? menu : undefined} />
            {typeof image === "string" && imageAssetLabel(image) && <span className="question-preview-image-label">{imageAssetLabel(image)}</span>}
            {!directImage && menu}
          </>;
        })()}
      </div>;
    })}
    {editor && onAdd && <Button
      variant="icon"
      color="primary"
      aria-label={editor.labels.addImage}
      title={editor.labels.addImage}
      icon={<ImagePlus />}
      className="question-preview-add-image"
      onClick={onAdd}
    />}
  </div>;
}

/** A list of accepted answers is shown, and edited in place, as one line of text. */
/** Between the values of a list: a comma as the student types it, or a sign the question shows there, such as "<". */
const answerListSeparator = (separator: unknown, values: readonly unknown[]) =>
  typeof separator === "string" && separator && !/^\s*[,;]\s*$/.test(separator) ? ` ${separator} `
    // A value with a comma of its own, such as 1,234, needs another sign after it.
    : values.some(value => String(value).includes(",")) ? "; " : ", ";
function splitAnswerList(text: string, separator: unknown, values: readonly unknown[]): string[] {
  const mark = answerListSeparator(separator, values).trim();
  return text.split(mark || /\s+/u).map(item => item.trim()).filter(Boolean);
}

/** "Trả lời (Chọn 1 đáp án đúng)": the heading of every answer says what to do, as in the GetGo app. */
export function AnswerHeading({ question, manifestPath, locale, language = "both", sample = false }: {
  question: RuntimeQuestion; manifestPath: string; locale: "en" | "vi";
  /** The language of the question's own instruction. */
  language?: "en" | "vi" | "both";
  /** The answer below is one of several right ones. */
  sample?: boolean;
}) {
  const copy = locale === "vi" ? vi : en;
  const note = useMemo(() => {
    try {
      const runtime = questionTestPayload(question);
      const own = localizedInputText(runtime.promptEn, runtime.promptVn, language);
      if (own) return { own };
      const prompt = answerPrompt(runtime);
      const hasPicture = Boolean(runtime.images?.length) || [runtime.textEn, runtime.textVn].some(text => text?.includes("!["));
      return { text: `${copy.questionTest.prompts[prompt]}${prompt === "listOrder" && hasPicture ? `. ${copy.questionTest.pictureLetters}` : ""}` };
    } catch {
      // An unfinished answer has no inputs yet; the preview itself shows what is wrong.
      return undefined;
    }
  }, [copy, language, question]);
  return <div className="question-preview-heading">{copy.quizCompare.answerColumn}
    {note && <span> ({note.own ? <span className="question-preview-answer-text"><PreviewValue manifestPath={manifestPath} value={note.own} alt="" /></span> : note.text}{sample && `. ${copy.quizCompare.sampleAnswerNote}`})</span>}
    {!note && sample && <span> ({copy.quizCompare.sampleAnswerNote})</span>}
  </div>;
}

/** One language of an explanation, as every question preview shows it. */
export function ExplanationPreview({ value, manifestPath, translation = false }: { value: string; manifestPath: string; translation?: boolean }) {
  return <div className={`question-preview-explanation-text${translation ? " question-preview-translation" : ""}`}>
    <MathText value={value} markdown renderAssetImage={(reference, alt) => <PreviewAsset manifestPath={manifestPath} value={reference} alt={alt} inline />} />
  </div>;
}

/** One value of the answer box, as its input shows it: label, value, unit. */
interface CorrectAnswerItem {
  value: unknown;
  unit?: unknown;
  /** Markdown shown on the left of the student's input. */
  inputLabel?: string;
  /** A dropdown's options: the value is then shown as its option's text. */
  options?: IQuizInputOption[];
  /** Set for a time picked with AM or PM, shown that way. */
  timeFormat?: QuizTimeFormat;
  /** Makes the value editable in place, without changing how it looks. */
  onChange?(value: string): void;
  onBlur?(): void;
}

export function CorrectAnswerPreview({ items, language = "en", editLabel, onEdit, answerType, manifestPath, label, showLabel = false, note, math = false, ...single }: Partial<CorrectAnswerItem> & {
  /** A short line under the answer. */
  note?: string;
  /** The values of an answer with several inputs, all in this one box. */
  items?: CorrectAnswerItem[];
  language?: "en" | "vi" | "both";
  editLabel?: string;
  /** Adds an edit button. */
  onEdit?(): void;
  answerType?: unknown;
  manifestPath: string;
  label: string;
  /** For a box without a heading above it. */
  showLabel?: boolean;
  /** Renders formulas in the value, such as an AI's answer written in LaTeX. */
  math?: boolean;
}) {
  const itemSeparator = items?.some(item => questionText(item.value).includes(",")) ? ";" : ",";
  const imageValue = items ? undefined : imageAnswerPreviewValue(answerType, single.value);
  const inline = (value: string, alt = "") => <span className="question-preview-answer-text"><PreviewValue manifestPath={manifestPath} value={value} alt={alt} /></span>;
  const answer = ({ value, unit, inputLabel, options, timeFormat, onChange, onBlur }: CorrectAnswerItem, name: string) => <>
    {inputLabel && inline(inputLabel)}
    <strong>
      {options?.length ? inline(inputAnswerText(questionText(value), options, language), name)
        : onChange ? <InlineAnswerText value={timeAnswerText(questionText(value), timeFormat)} label={name} onChange={onChange} onBlur={onBlur} />
        : math ? <MathText value={questionText(value)} /> : timeAnswerText(questionText(value), timeFormat)}
      {unit ? <>{" "}{inline(String(unit))}</> : ""}
    </strong>
  </>;
  return (
    <div className={`question-preview-correct-answer${imageValue ? " is-image-answer" : ""}`}>
      <div className="question-preview-correct-answer-content">
        {/* The heading above the box says what it is. */}
        <span className={showLabel ? undefined : "sr-only"}>{label}:</span>
        {items ? items.map((item, index) => <span className="question-preview-answer-item" key={index}>
            {/* "Figure 1: 4535"; a label that already ends in a sign, such as "a)" or "x =", stays as it is. */}
            {answer({ ...item, inputLabel: item.inputLabel?.replace(/([\p{L}\p{N}])\s*$/u, "$1:") }, `${label} ${index + 1}`)}
            {index < items.length - 1 && <span>{itemSeparator}</span>}
          </span>)
          : imageValue ? <PreviewValue manifestPath={manifestPath} value={imageValue} alt={label} />
          : answer({ value: undefined, ...single }, label)}
        {note && <small className="question-preview-answer-note" role="status">{note}</small>}
      </div>
      {onEdit && <TableActionButton variant="icon" color="neutral" className="question-preview-edit-answer" icon={<Pencil />} title={editLabel} aria-label={editLabel} onClick={onEdit} />}
      <Check size={16} strokeWidth={2.5} aria-hidden="true" />
    </div>
  );
}

type QuestionPreviewProps = {
  question: RuntimeQuestion;
  heading?: ReactNode;
  params?: Record<string, unknown>;
  generationPerformance?: GenerationPerformance;
  manifestPath: string;
  supportedLanguages?: Array<"en" | "vi">;
  choiceLayout?: "vertical" | "horizontal";
  density?: "comfortable" | "compact";
  locale?: "en" | "vi";
  onImageClick?: (value: string) => void;
  imageActionLabel?: string;
  editor?: QuestionPreviewEditor;
  explanationPreferenceKey?: string;
  /** English and Vietnamese side by side (question text and explanation); the answer area stays shared. */
  languageColumns?: boolean;
  /** Text and images only, no answer area: a shared context, which has no answer. */
  hideAnswer?: boolean;
  /** No explanation: the question as players first see it. */
  hideExplanation?: boolean;
  /** Replaces the answer area, such as with answer boxes when testing the question. */
  answerSlot?: ReactNode;
};

class QuestionPreviewErrorBoundary extends Component<{
  children: ReactNode;
  supportedLanguages: Array<"en" | "vi">;
}, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[GetGo Tools][Question preview][render failed]", {
      error,
      componentStack: info.componentStack,
    });
  }

  render() {
    if (!this.state.error) return this.props.children;
    const showEnglish = this.props.supportedLanguages.includes("en");
    const showVietnamese = this.props.supportedLanguages.includes("vi");
    return (
      <div className="question-editor-errors" role="alert">
        <strong>
          {showEnglish ? "Preview could not be rendered" : "Không thể hiển thị bản xem trước"}
        </strong>
        {showEnglish && showVietnamese && <span>Không thể hiển thị bản xem trước</span>}
        <pre>{this.state.error.message}</pre>
      </div>
    );
  }
}

function QuestionPreviewContent({
  question,
  heading,
  params,
  generationPerformance,
  manifestPath,
  supportedLanguages = ["en", "vi"],
  choiceLayout = "vertical",
  density = "comfortable",
  locale = "en",
  onImageClick,
  imageActionLabel,
  editor,
  explanationPreferenceKey,
  languageColumns = false,
  hideAnswer = false,
  hideExplanation = false,
  answerSlot,
}: QuestionPreviewProps) {
  const columns = (content: ReactNode) => languageColumns ? <div className="question-preview-language-columns">{content}</div> : content;
  const questionCaret = useRef<QuestionTextCaret | null>(null);
  const [hasQuestionCaret, setHasQuestionCaret] = useState(false);
  const rememberQuestionCaret = (caret: QuestionTextCaret) => {
    questionCaret.current = caret;
    setHasQuestionCaret(true);
  };
  const explanationCaret = useRef<QuestionTextCaret | null>(null);
  const [hasExplanationCaret, setHasExplanationCaret] = useState(false);
  const rememberExplanationCaret = (caret: QuestionTextCaret) => {
    explanationCaret.current = caret;
    setHasExplanationCaret(true);
  };
  const insertInlineImage = (reference: string, field: "question" | "explanation" = "question") => {
    const caretRef = field === "explanation" ? explanationCaret : questionCaret;
    const caret = caretRef.current;
    if (!editor || !caret?.element.isConnected || !caret.element.contains(caret.range.startContainer)) return;
    const { element, range, language } = caret;
    const label = (imageAssetLabel(reference) || (language === "vi" ? "Hình" : "Figure")).replace(/[\[\]\r\n]/g, " ");
    const node = createInlineImageNode(`![${label}](${reference})`);
    const line = range.startContainer;
    const placeholder = line instanceof HTMLElement && line !== element && line.childNodes.length === 1
      && line.firstChild instanceof HTMLBRElement ? line.firstChild : undefined;
    range.insertNode(node);
    placeholder?.remove();
    range.setStartAfter(node);
    range.collapse(true);
    // The field's own input handler reads the Markdown back and reports the change.
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.focus();
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    caretRef.current = caret;
  };
  const previewCopy = (locale === "vi" ? vi : en).quizCompare;
  const indexedPartText = (value: unknown, index: number) => {
    const text = questionText(value).replace(/^\s*(?:[a-z]|\d+)[.)]\s*/i, "");
    return text.trim() ? `${String.fromCharCode(97 + index)}. ${text}` : "";
  };
  const choices = Object.entries(question.answer?.choices ?? {});
  const inputParts = question.answer?.type === "multiple_input" && Array.isArray(question.answer?.inputs)
    ? question.answer.inputs as Array<Record<string, unknown>>
    : [];
  const correct = Array.isArray(question.answer?.correct)
    ? question.answer.correct.map(String)
    : [String(question.answer?.correct ?? "")];
  // One input for each label, also for "6, 26" when the question text asks a) and b).
  const labelledAnswer = questionLabelledAnswers(question);
  const inputLanguage = supportedLanguages.length > 1 ? "both" as const : supportedLanguages[0] ?? "en";
  const inputTexts = (input: Record<string, unknown> | undefined) => ({
    inputLabel: localizedInputText(input?.label_en as string | undefined, input?.label_vn as string | undefined, inputLanguage),
    unit: localizedInputText(input?.unit as string | undefined, input?.unit_vn as string | undefined, inputLanguage),
    options: input?.inputType === "dropdown" ? input.options as IQuizInputOption[] | undefined : undefined,
    timeFormat: input?.inputType === "time" && input.timeFormat === "12h" ? "12h" as const : undefined,
    language: inputLanguage,
    editLabel: previewCopy.editAnswer,
    onEdit: editor?.onEditAnswer,
  });
  /** "7 or 11" when any one of several values is right. */
  const rightAnswer = (input: { correct?: unknown; accepted?: unknown; inputType?: unknown; timeFormat?: unknown }) =>
    acceptedAnswers(input)?.map(value => timeAnswerText(value, input.timeFormat === "12h" ? "12h" : undefined)).join(` ${previewCopy.or} `) ?? input.correct;
  const orderOptions = (question.answer?.options ?? []) as IQuizInputOption[];
  const isMultipleAnswer = question.answer?.type === "multiple_answer";
  const verify = isMultipleAnswer || labelledAnswer ? QuizValueSerializer.serialize(question.answer?.verify) : undefined;
  // With a verifier the stored answer is only a sample, so the preview confirms that the verifier accepts it.
  const sampleCheck = QuizValueSerializer.isFunctionJson(verify)
    ? checkAnswer(labelledAnswer
      ? { verify, inputParts: labelledAnswer.map(({ value }) => ({ inputType: resolveQuizAnswerInputType({ type: "input", correct: value }) })) }
      : { verify, inputType: question.answer?.inputType === "text" ? "text" : "number" }, JSON.stringify(labelledAnswer?.map(({ value }) => value) ?? correct))
    : undefined;
  const showEnglish = supportedLanguages.includes("en");
  const showVietnamese = supportedLanguages.includes("vi");
  const englishExplanation = questionText(question.explanation?.en);
  const vietnameseExplanation = questionText(question.explanation?.vi);
  const explanationImageEntries = (Array.isArray(question.explanation?.images) ? question.explanation.images as unknown[] : [])
    .map((image, index) => ({ image, index }))
    .filter((entry): entry is { image: string; index: number } => typeof entry.image === "string");
  const explanationInlineReferences = [englishExplanation, vietnameseExplanation].flatMap(inlineImageAssetReferences);
  // Outside edit mode, an image already placed inside the text shows there only (the rule shared with the web).
  const explanationImages = editor ? explanationImageEntries.map(entry => entry.image)
    : imagesOutsideText(explanationImageEntries.map(entry => entry.image), [englishExplanation, vietnameseExplanation]);
  const listedExplanationAssets = new Set(explanationImageEntries.map(entry => imageAssetPath(entry.image)));
  const explanationInlineOnly = editor ? explanationInlineReferences.filter(reference => {
    const asset = imageAssetPath(reference);
    if (listedExplanationAssets.has(asset)) return false;
    listedExplanationAssets.add(asset);
    return true;
  }) : [];
  const explanationImageEditing = Boolean(editor?.onAddExplanationImage);
  const explanationCaretHandler = explanationImageEditing && editor?.labels.insertInlineImage ? rememberExplanationCaret : undefined;
  const showVietnameseExplanation = showVietnamese
    && vietnameseExplanation.trim().length > 0
    && !(showEnglish && englishExplanation.trim().length > 0
      && renderedTextMatches(englishExplanation, vietnameseExplanation));
  const localizedText = localizedPreviewText(question.text_en, question.text_vn, supportedLanguages);
  const inlineReferences = [question.text_en, question.text_vn]
    .flatMap(value => inlineImageAssetReferences(questionText(value)));
  const bodyImages = question.image_datas ?? [];
  const questionImages = editor ? bodyImages : imagesOutsideText(bodyImages, [localizedText.primary, localizedText.secondary]);
  const listedAssets = new Set(bodyImages.filter((image): image is string => typeof image === "string").map(imageAssetPath));
  const inlineOnly = editor?.onEditImageProperties ? inlineReferences.filter(reference => {
    const asset = imageAssetPath(reference);
    if (listedAssets.has(asset)) return false;
    listedAssets.add(asset);
    return true;
  }) : [];
  const hasExplanation = !hideExplanation && (
    (showEnglish && englishExplanation.trim().length > 0) ||
    showVietnameseExplanation ||
    explanationImages.length > 0);
  const explanationContent = hasExplanation ? <>
    {columns(<>{showEnglish && englishExplanation.trim() && (editor
      ? <InlineEditableText locale={locale} className="question-preview-explanation-text" value={englishExplanation} label={editor.labels.englishExplanation} onChange={(value) => editor.onExplanationChange("en", value)} onCaret={explanationCaretHandler ? (element, range) => explanationCaretHandler({ language: "en", element, range }) : undefined} renderAssetImage={(reference, alt) => <PreviewAsset manifestPath={manifestPath} value={reference} alt={alt} inline />} renderInlineImage={(reference, alt, update) => <InlineImageChipContent manifestPath={manifestPath} reference={reference} alt={alt} editor={editor} update={update} />} />
      : <ExplanationPreview value={englishExplanation} manifestPath={manifestPath} />
    )}
    {showVietnameseExplanation && (editor
      ? <InlineEditableText locale={locale} className={showEnglish && englishExplanation.trim() ? "question-preview-explanation-text question-preview-translation" : "question-preview-explanation-text"} value={vietnameseExplanation} label={editor.labels.vietnameseExplanation} onChange={(value) => editor.onExplanationChange("vi", value)} onCaret={explanationCaretHandler ? (element, range) => explanationCaretHandler({ language: "vi", element, range }) : undefined} renderAssetImage={(reference, alt) => <PreviewAsset manifestPath={manifestPath} value={reference} alt={alt} inline />} renderInlineImage={(reference, alt, update) => <InlineImageChipContent manifestPath={manifestPath} reference={reference} alt={alt} editor={editor} update={update} />} />
      : <ExplanationPreview value={vietnameseExplanation} manifestPath={manifestPath} translation={showEnglish && englishExplanation.trim().length > 0} />)}</>)}
    {editor && explanationImageEditing ? <EditableImageGallery
      items={[
        ...explanationImageEntries.map(({ image, index }) => ({ image, index, inline: false })),
        ...explanationInlineOnly.map(image => ({ image, index: -1, inline: true })),
      ]}
      editor={editor}
      manifestPath={manifestPath}
      altPrefix="Explanation illustration"
      canInsertInline={hasExplanationCaret}
      onChoose={editor.onChooseExplanationImage}
      onProperties={editor.onEditImageProperties ? (item) => editor.onEditImageProperties?.(item.inline ? { kind: "inline", reference: item.image } : { kind: "explanation", index: item.index }) : undefined}
      onResetSize={editor.onResetImageSize ? (item) => editor.onResetImageSize?.(item.inline ? { kind: "inline", reference: item.image } : { kind: "explanation", index: item.index }) : undefined}
      onInsertInline={(reference) => insertInlineImage(reference, "explanation")}
      onEditLabel={editor.onEditExplanationImageLabel}
      onDelete={editor.allowImageCollectionChanges === false && editor.allowImageDeletion !== true ? undefined : editor.onDeleteExplanationImage}
      onAdd={editor.allowImageCollectionChanges === false ? undefined : editor.onAddExplanationImage}
    /> : explanationImages.length > 0 && <div className="question-preview-explanation-images">
      {explanationImages.map((image, index) => <PreviewValue
        key={`${image}-${index}`}
        manifestPath={manifestPath}
        value={image}
        alt={`Explanation illustration ${index + 1}`}
        onImageClick={onImageClick}
        imageActionLabel={imageActionLabel}
      />)}
    </div>}
  </> : null;
  const showsSample = Boolean(sampleCheck);
  const sampleStatus = sampleCheck && <div className="question-preview-solution-status">
      <span>{previewCopy.answerCheck}</span>
      <strong className={sampleCheck.correct ? undefined : "v2-inline-error"}>
        {sampleCheck.error
          ? `${previewCopy.verifierFailed} ${sampleCheck.error}`
          : sampleCheck.correct ? previewCopy.verifierUsed : previewCopy.verifierRejectsSample}
      </strong>
    </div>;
  // The shared answer area: choices, or the correct answer(s), and the solution requirement.
  const written = editor?.writtenAnswer;
  const answerArea = <>
        {written ? (
          <CorrectAnswerPreview manifestPath={manifestPath} {...inputTexts(question.answer)} options={undefined} label={previewCopy.correctAnswer}
            value={written.value} timeFormat={hasTimePeriod(written.value) ? "12h" : undefined} note={written.note} onChange={written.onChange} onBlur={written.onBlur} />
        ) : inputParts.length ? (
          <div className="question-preview-multiple-inputs">
            {inputParts.map((part, index) => (questionText(part.question_en) || questionText(part.question_vn)) && (
              <section className="question-preview-input-part" key={index}>
                <LocalizedPreviewText
                  manifestPath={manifestPath}
                  textEn={indexedPartText(part.question_en, index)}
                  textVn={indexedPartText(part.question_vn, index)}
                  supportedLanguages={supportedLanguages}
                />
              </section>
            ))}
            <CorrectAnswerPreview
              {...inputTexts(undefined)}
              manifestPath={manifestPath}
              label={previewCopy.correctAnswer}
              items={inputParts.map((part, index) => {
                const partCorrect = part.correct ?? correct[index] ?? "";
                const group = groupedAnswers(partCorrect);
                const partList = part.type === "multiple_answer" || Array.isArray(partCorrect);
                const { inputLabel, unit, options, timeFormat } = inputTexts(part);
                const letter = `${String.fromCharCode(97 + index)})`;
                return {
                  value: Array.isArray(partCorrect)
                    ? partCorrect.map(String).join(answerListSeparator(part.separator, partCorrect))
                    : group ? answerText(undefined, group)
                    : rightAnswer({ ...part, correct: partCorrect }),
                  unit, options, timeFormat,
                  // The letter ties the value to its question above; an input with only a label needs none.
                  inputLabel: questionText(part.question_en) || questionText(part.question_vn) || !inputLabel
                    ? [letter, inputLabel].filter(Boolean).join(" ") : inputLabel,
                  onChange: editor?.onCorrectAnswerChange && ((value: string) => editor.onCorrectAnswerChange?.(partList ? splitAnswerList(value, part.separator, Array.isArray(partCorrect) ? partCorrect : []) : value, index)),
                };
              })}
            />
          </div>
        ) : isItemAnswer(question.answer) ? <>
          <CorrectAnswerPreview manifestPath={manifestPath} label={previewCopy.correctAnswer} language={inputLanguage}
            editLabel={previewCopy.editAnswer} onEdit={editor?.onEditAnswer}
            items={correct.map((value, index) => ({ value, ...(isPickAnswer(question.answer) ? {} : { inputLabel: `${index + 1}.` }), options: orderOptions }))} />
          {orderOptions.length > correct.length && <div className="question-preview-other-items">
            <span>{previewCopy.otherItems}</span>
            {orderOptions.filter(option => !correct.includes(option.value)).map(option => <span className="question-preview-answer-text" key={option.value}>
              <PreviewValue manifestPath={manifestPath} value={inputAnswerText(option.value, orderOptions, inputLanguage)} alt={option.value} />
            </span>)}
          </div>}
        </> : isMultipleAnswer ? <>
          <CorrectAnswerPreview manifestPath={manifestPath} {...inputTexts(question.answer)} label={sampleCheck ? previewCopy.sampleAnswer : previewCopy.correctAnswer} value={correct.join(answerListSeparator(question.answer.separator, correct))}
            onChange={editor?.onCorrectAnswerChange && (value => editor.onCorrectAnswerChange?.(splitAnswerList(value, question.answer.separator, correct)))} />
          {sampleStatus}
        </> : choices.length ? (
          <div className="question-preview-choices">
            {choices.map(([label, value]) => {
              const otherChoice = label === question.answer.otherChoiceKey;
              const imageChoice = typeof value === "string" && (value.startsWith("asset:") || value.startsWith("data:image/"));
              // Text with inline images is edited in place too: images show as chips with their own menu.
              const editableChoice = Boolean(editor && !imageChoice && (editor.canEditChoice?.(label, value) ?? true));
              const showChoiceMenu = Boolean(editor && (imageChoice || editor.allowChoiceStateChanges !== false));
              const canPickChoiceImage = imageChoice || (!otherChoice && editor?.allowChoiceStateChanges !== false);
              const authoredChoice = otherChoice ? value : formatAuthoringChoice(question.answer, value);
              // Not a list, and pictures stay with their words, even before Normalize runs.
              const choiceValue = typeof authoredChoice === "string" && !imageChoice ? normalizeChoiceMarkdown(authoredChoice) : authoredChoice;
              const unit = otherChoice ? undefined : question.answer.unit;
              const displayChoice = choiceDisplayValue(choiceValue, unit);
              const storedVietnamese = showVietnamese ? question.answer.choices_vn?.[label] : undefined;
              const editsVietnamese = Boolean(editableChoice && editor!.onVietnameseChoiceChange && editor!.labels.vietnameseChoiceLabel);
              const secondChoice = showVietnamese ? secondChoiceText(question.answer, label) : undefined;
              const onlyVietnamese = !editor && !showEnglish && secondChoice;
              return (
              <div
                className={[correct.includes(label) ? "is-correct" : "", otherChoice ? "is-other-choice" : ""].filter(Boolean).join(" ")}
                key={label}
              >
                <b>{label}.</b>
                <div className="question-preview-choice-value">{editableChoice ? <InlineEditableText
                  value={questionText(choiceValue)}
                  label={editor!.labels.choiceLabel.replace("{label}", label)}
                  onChange={(next) => editor!.onChoiceChange(label, next)}
                  renderAssetImage={(reference, alt) => <PreviewAsset manifestPath={manifestPath} value={reference} alt={alt} inline />}
                  renderInlineImage={(reference, alt, update) => <InlineImageChipContent manifestPath={manifestPath} reference={reference} alt={alt} editor={editor!} update={update} />}
                /> : onlyVietnamese ? <PreviewValue manifestPath={manifestPath} value={secondChoice} alt={`Choice ${label}`} /> : <>
                  <PreviewValue manifestPath={manifestPath} value={displayChoice.value} alt={`Choice ${label}`} onImageClick={onImageClick} imageActionLabel={imageActionLabel} />
                  {displayChoice.trailingUnit ? ` ${displayChoice.trailingUnit}` : ""}
                </>}{editableChoice && unit && <span className="question-preview-choice-unit"> {String(unit)}</span>}
                  {editsVietnamese ? storedVietnamese !== undefined && <InlineEditableText
                    className="question-preview-translation question-preview-choice-translation"
                    locale="vi"
                    value={storedVietnamese}
                    label={editor!.labels.vietnameseChoiceLabel!.replace("{label}", label)}
                    onChange={(next) => editor!.onVietnameseChoiceChange!(label, next)}
                    renderAssetImage={(reference, alt) => <PreviewAsset manifestPath={manifestPath} value={reference} alt={alt} inline />}
                    renderInlineImage={(reference, alt, update) => <InlineImageChipContent manifestPath={manifestPath} reference={reference} alt={alt} editor={editor!} update={update} />}
                  /> : !onlyVietnamese && secondChoice && <div className="question-preview-translation question-preview-choice-translation">
                    <PreviewValue manifestPath={manifestPath} value={secondChoice} alt={`Choice ${label}`} />
                  </div>}</div>
                {showChoiceMenu && editor && <ActionMenu
                  iconOnly
                  variant="icon"
                  color="neutral"
                  label={editor.labels.choiceActions.replace("{label}", label)}
                  triggerTabIndex={-1}
                  buttonClassName="question-preview-choice-menu"
                  items={[
                    ...(canPickChoiceImage ? [{ id: "choose-image", label: editor.labels.chooseImage, icon: Images, onSelect: () => editor.onChooseChoiceImage(label) }] : []),
                    ...(editor.onEditImageProperties && editor.labels.imageProperties && typeof value === "string" && value.startsWith("asset:")
                      ? [{ id: "image-properties", label: editor.labels.imageProperties, icon: SlidersHorizontal, onSelect: () => editor.onEditImageProperties?.({ kind: "choice", label }) }]
                      : []),
                    ...(editor.onResetImageSize && editor.labels.resetImageSize && typeof value === "string" && value.startsWith("asset:")
                      ? [{ id: "reset-image-size", label: editor.labels.resetImageSize, icon: RotateCcw, onSelect: () => editor.onResetImageSize?.({ kind: "choice", label }) }]
                      : []),
                    ...(imageChoice && editor.allowChoiceStateChanges !== false ? [{ id: "change-to-value", label: editor.labels.changeChoiceToValue, icon: Type, onSelect: () => editor.onChoiceChange(label, "") }] : []),
                    ...(editsVietnamese && editor.allowChoiceStateChanges !== false && editor.labels.addVietnameseChoice && editor.labels.removeVietnameseChoice
                      ? [storedVietnamese === undefined
                        ? { id: "add-vietnamese", label: editor.labels.addVietnameseChoice, icon: Languages, onSelect: () => editor.onVietnameseChoiceChange!(label, "") }
                        : { id: "remove-vietnamese", label: editor.labels.removeVietnameseChoice, icon: Languages, onSelect: () => editor.onVietnameseChoiceChange!(label, undefined) }]
                      : []),
                    ...(editor.allowChoiceStateChanges === false ? [] : [
                      { id: "correct", label: editor.labels.setCorrectChoice, icon: CheckCircle2, trailingIcon: correct.includes(label) ? Check : undefined, onSelect: () => editor.onSetCorrectChoice(label) },
                      ...(correct.some(key => key && key !== label)
                        ? [{ id: "also-correct", label: correct.includes(label) ? editor.labels.removeCorrectChoice : editor.labels.addCorrectChoice, icon: ListChecks, onSelect: () => editor.onToggleCorrectChoice(label) }]
                        : []),
                      { id: "other", label: otherChoice ? editor.labels.clearOtherChoice : editor.labels.setOtherChoice, icon: Asterisk, trailingIcon: otherChoice ? Check : undefined, onSelect: () => editor.onSetOtherChoice(otherChoice ? undefined : label) },
                    ]),
                  ]}
                />}
              </div>
              );
            })}
          </div>
        ) : (
          <>
          <CorrectAnswerPreview
            value={labelledAnswer ? answerText(question.answer?.correct, labelledAnswer) : rightAnswer(question.answer ?? {})}
            {...inputTexts(question.answer)}
            answerType={question.answer?.type}
            manifestPath={manifestPath}
            label={sampleCheck ? previewCopy.sampleAnswer : previewCopy.correctAnswer}
            onChange={editor?.onCorrectAnswerChange && (value => editor.onCorrectAnswerChange?.(value))}
          />
          {sampleStatus}
          </>
        )}
        {question.answer?.solutionRequired === true && (
          <div className="question-preview-solution-status">
            <span>{previewCopy.solutionField}</span>
            <strong>{previewCopy.solutionRequiredState}</strong>
          </div>
        )}
  </>;
  // Wide read-only previews: a table with English and Vietnamese columns (question row, explanation row) and the shared
  // answer on the right, spanning both rows. Choices are always a vertical list there. Narrow widths stack the cells.
  const threeColumns = languageColumns && !editor && showEnglish && showVietnamese && !hideAnswer;
  const questionGallery = <EditableImageGallery
          items={[
            ...questionImages.map((image, index) => ({ image, index, inline: false })),
            ...inlineOnly.map(image => ({ image, index: -1, inline: true })),
          ]}
          editor={editor}
          manifestPath={manifestPath}
          altPrefix="Question illustration"
          onImageClick={onImageClick}
          imageActionLabel={imageActionLabel}
          canInsertInline={hasQuestionCaret}
          onChoose={editor?.onChooseQuestionImage}
          onProperties={editor?.onEditImageProperties ? (item) => editor.onEditImageProperties?.(item.inline ? { kind: "inline", reference: item.image } : { kind: "question", index: item.index }) : undefined}
          onResetSize={editor?.onResetImageSize ? (item) => editor.onResetImageSize?.(item.inline ? { kind: "inline", reference: item.image } : { kind: "question", index: item.index }) : undefined}
          onInsertInline={(reference) => insertInlineImage(reference, "question")}
          onEditLabel={editor?.onEditQuestionImageLabel}
          onDelete={!editor || (editor.allowImageCollectionChanges === false && editor.allowImageDeletion !== true) ? undefined : editor.onDeleteQuestionImage}
          onAdd={editor && editor.allowImageCollectionChanges !== false ? editor.onAddQuestionImage : undefined}
        />;
  const languageExplanation = (value: string) => value.trim()
    ? <ExplanationPreview value={value} manifestPath={manifestPath} />
    : null;
  return (
    <div className={`question-preview question-surface is-choice-layout-${choiceLayout} is-density-${density}${editor ? " is-editing" : ""}`}>
      <div className="question-preview-content">
        {heading && <div className="question-preview-heading">{heading}</div>}
        {!threeColumns && columns(<LocalizedPreviewText
          manifestPath={manifestPath}
          textEn={question.text_en}
          textVn={question.text_vn}
          supportedLanguages={supportedLanguages}
          locale={locale}
          editor={editor}
          onQuestionCaret={editor?.labels.insertInlineImage ? rememberQuestionCaret : undefined}
        />)}
        {!threeColumns && (Boolean(questionImages.length) || editor) && questionGallery}
        {!threeColumns && !hideAnswer && <section className="question-preview-section">
          <AnswerHeading question={question} manifestPath={manifestPath} locale={locale} language={inputLanguage} sample={showsSample && !answerSlot} />
          {answerSlot ?? answerArea}
        </section>}
        {threeColumns && <table className="question-preview-table">
          <thead><tr><th /><th>English</th><th>Tiếng Việt</th><th><AnswerHeading question={question} manifestPath={manifestPath} locale={locale} language={inputLanguage} sample={showsSample} /></th></tr></thead>
          <tbody>
            <tr>
              <th scope="row" rowSpan={questionImages.length ? 2 : 1}>{previewCopy.questionRow}</th>
              <td lang="en"><LocalizedPreviewText manifestPath={manifestPath} textEn={question.text_en} textVn={question.text_vn} supportedLanguages={["en"]} /></td>
              <td lang="vi"><LocalizedPreviewText manifestPath={manifestPath} textEn={question.text_en} textVn={question.text_vn} supportedLanguages={["vi"]} /></td>
              <td className="is-answer" rowSpan={1 + (questionImages.length ? 1 : 0) + (hasExplanation ? 1 : 0)}>
                {answerArea}
                {explanationImages.length > 0 && <div className="question-preview-explanation-images">
                  {explanationImages.map((image, index) => <PreviewValue key={`${image}-${index}`} manifestPath={manifestPath} value={image}
                    alt={`Explanation illustration ${index + 1}`} onImageClick={onImageClick} imageActionLabel={imageActionLabel} />)}
                </div>}
              </td>
            </tr>
            {/* Question images that are not inside the text: below the question, one cell for both languages. */}
            {questionImages.length > 0 && <tr><td colSpan={2} className="is-question-images">{questionGallery}</td></tr>}
            {hasExplanation && <tr>
              <th scope="row">{previewCopy.explanation}</th>
              <td lang="en">{languageExplanation(englishExplanation)}</td>
              <td lang="vi">{languageExplanation(vietnameseExplanation)}</td>
            </tr>}
          </tbody>
        </table>}
        {!threeColumns && hasExplanation && (explanationPreferenceKey && !editor
          ? <AccordionSection className="question-preview-explanation-disclosure" variant="inline" title={previewCopy.explanation} expanded={false} preferenceKey={explanationPreferenceKey}>
              {explanationContent}
            </AccordionSection>
          : <section className="question-preview-section"><div className="question-preview-heading">{previewCopy.explanation}</div>{explanationContent}</section>
        )}
      </div>
      {params && (
        <div className="question-preview-generation-meta">
          <div className="question-preview-params">
            <span>Generated parameters</span>
            <code>{JSON.stringify(params)}</code>
          </div>
          {generationPerformance && (
            <div className="question-preview-performance">
              <span>Generation time</span>
              <span>
                <code>{generationPerformance.durationMs} ms</code>
                <strong className={`is-${generationPerformance.speed}`}>
                  {generationPerformance.speed === "fast"
                    ? "Fast"
                    : generationPerformance.speed === "normal"
                      ? "Normal"
                      : "Slow"}
                </strong>
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function QuestionPreview(props: QuestionPreviewProps) {
  const supportedLanguages = props.supportedLanguages ?? ["en", "vi"];
  return (
    <QuestionPreviewErrorBoundary
      key={String(props.question.question_no)}
      supportedLanguages={supportedLanguages}
    >
      <QuestionPreviewContent {...props} supportedLanguages={supportedLanguages} />
    </QuestionPreviewErrorBoundary>
  );
}

// Memoized so unrelated parent state (e.g. typing in the AI chat composer) does not re-render the preview.
export const QuestionReviewPreview = memo(function QuestionReviewPreview(props: Omit<QuestionPreviewProps, "choiceLayout" | "density">) {
  return <QuestionPreview {...props} choiceLayout="horizontal" density="compact" />;
});
