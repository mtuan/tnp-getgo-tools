import { inlineImageAssetReferences } from "../domain/inline-image-asset";
import { Component, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ErrorInfo, type ReactNode } from "react";
import { Asterisk, Check, CheckCircle2, ImagePlus, Images, SlidersHorizontal, Tag, Trash2, Type } from "lucide-react";
import {
  formatAuthoringChoice,
  type RuntimeQuestion,
} from "../../features/quiz-editor/components/question-service";
import { parseMathText } from "@tnp/getgo-logics/quiz-builder";
import { choiceDisplayValue, displayQuestionValue } from "../../features/quiz-editor/domain/question-value-display";
import { MathText } from "./MathText";
import { localizedPreviewText } from "./question-preview-language";
import type { GenerationPerformance } from "../../features/quiz-editor/domain/generation-performance";
import { imageAssetLabel, imageAssetPath, parseImageAssetReference } from "../domain/image-asset-reference";
import { Button } from "./Button";
import { AccordionSection } from "./Accordion";
import { ActionMenu } from "./ActionMenu";
import { imageAnswerPreviewValue } from "../../features/quiz-editor/domain/question-image-answer";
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
    setOtherChoice: string;
    clearOtherChoice: string;
    chooseImage: string;
    changeChoiceToValue: string;
    deleteImage: string;
    editImageLabel: string;
    insertInlineImage?: string;
    imageProperties?: string;
  };
  onQuestionTextChange(language: "en" | "vi", value: string): void;
  onExplanationChange(language: "en" | "vi", value: string): void;
  onChoiceChange(label: string, value: string): void;
  onSetCorrectChoice(label: string): void;
  onSetOtherChoice(label: string | undefined): void;
  onChooseChoiceImage(label: string): void;
  onChooseQuestionImage(index: number): void;
  onDeleteQuestionImage(index: number): void;
  onEditQuestionImageLabel?(index: number): void;
  onEditImageProperties?(target: { kind: "question"; index: number } | { kind: "explanation"; index: number } | { kind: "choice"; label: string } | { kind: "inline"; reference: string }): void;
  onAddQuestionImage(): void;
  onChooseExplanationImage?(index: number): void;
  onDeleteExplanationImage?(index: number): void;
  onEditExplanationImageLabel?(index: number): void;
  onAddExplanationImage?(): void;
  canEditChoice?(label: string, value: unknown): boolean;
  allowChoiceStateChanges?: boolean;
  allowImageCollectionChanges?: boolean;
  allowImageDeletion?: boolean;
};

function setInlineEditableValue(element: HTMLDivElement, value: string, spacedLines: boolean) {
  if (!spacedLines || !value.includes("\n")) {
    element.innerText = value;
    return;
  }
  const [firstLine, ...remainingLines] = value.split("\n");
  element.replaceChildren(document.createTextNode(firstLine ?? ""));
  remainingLines.forEach((line) => {
    const lineElement = document.createElement("div");
    if (line) lineElement.textContent = line;
    else lineElement.append(document.createElement("br"));
    element.append(lineElement);
  });
}

type QuestionTextCaret = {
  language: "en" | "vi";
  element: HTMLDivElement;
  range: Range;
};

function InlineEditableText({ value, label, className = "", spacedLines = false, onChange, onCaret, renderAssetImage }: {
  value: string;
  label: string;
  className?: string;
  spacedLines?: boolean;
  onChange(value: string): void;
  onCaret?(element: HTMLDivElement, range: Range): void;
  renderAssetImage?: (reference: string, alt: string) => ReactNode;
}) {
  const element = useRef<HTMLDivElement>(null);
  const preserveSelectionOnMouseUp = useRef(false);
  const [editing, setEditing] = useState(false);
  const hasMath = parseMathText(value).some(segment => segment.type === "math");
  const rememberCaret = (field: HTMLDivElement) => {
    const selection = window.getSelection();
    if (!onCaret || !selection?.focusNode || !field.contains(selection.focusNode)) return;
    const caret = document.createRange();
    caret.setStart(selection.focusNode, selection.focusOffset);
    caret.collapse(true);
    onCaret(field, caret);
  };
  useLayoutEffect(() => {
    if (!element.current || document.activeElement === element.current) return;
    if (element.current.innerText !== value) setInlineEditableValue(element.current, value, spacedLines);
  }, [spacedLines, value]);
  useLayoutEffect(() => {
    if (editing && element.current && document.activeElement !== element.current) element.current.focus();
  }, [editing]);
  const classes = `question-preview-inline-editable${spacedLines ? " is-spaced-lines" : ""} ${className}`.trim();
  if (hasMath && !editing) return <div
    className={classes}
    role="textbox"
    aria-label={label}
    aria-multiline="true"
    data-placeholder={label}
    tabIndex={0}
    onClick={() => setEditing(true)}
    onFocus={() => setEditing(true)}
  >
    <MathText value={value} markdown spacedLines={spacedLines} renderAssetImage={renderAssetImage} />
  </div>;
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
      preserveSelectionOnMouseUp.current = document.activeElement !== event.currentTarget;
    }}
    onFocus={(event) => {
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
      if (!onCaret && preserveSelectionOnMouseUp.current) event.preventDefault();
      preserveSelectionOnMouseUp.current = false;
      rememberCaret(event.currentTarget);
    }}
    onKeyUp={(event) => rememberCaret(event.currentTarget)}
    onBlur={(event) => {
      rememberCaret(event.currentTarget);
      preserveSelectionOnMouseUp.current = false;
      if (hasMath) setEditing(false);
    }}
    onInput={(event) => {
      rememberCaret(event.currentTarget);
      onChange(event.currentTarget.innerText);
    }}
  />;
}

function LocalizedPreviewText({
  textEn,
  textVn,
  supportedLanguages,
  editor,
  manifestPath,
  onQuestionCaret,
}: {
  textEn: unknown;
  textVn: unknown;
  supportedLanguages: Array<"en" | "vi">;
  editor?: QuestionPreviewEditor;
  manifestPath: string;
  onQuestionCaret?(caret: QuestionTextCaret): void;
}) {
  if (editor) return <>
    {supportedLanguages.includes("en") && <InlineEditableText spacedLines value={questionText(textEn)} label={editor.labels.englishQuestion} onChange={(value) => editor.onQuestionTextChange("en", value)} onCaret={onQuestionCaret ? (element, range) => onQuestionCaret({ language: "en", element, range }) : undefined} renderAssetImage={(reference, alt) => <PreviewAsset manifestPath={manifestPath} value={reference} alt={alt} inline />} />}
    {supportedLanguages.includes("vi") && <InlineEditableText spacedLines className="question-preview-translation" value={questionText(textVn)} label={editor.labels.vietnameseQuestion} onChange={(value) => editor.onQuestionTextChange("vi", value)} onCaret={onQuestionCaret ? (element, range) => onQuestionCaret({ language: "vi", element, range }) : undefined} renderAssetImage={(reference, alt) => <PreviewAsset manifestPath={manifestPath} value={reference} alt={alt} inline />} />}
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

export function PreviewAsset({
  manifestPath,
  value,
  alt,
  onClick,
  actionLabel,
  inline = false,
}: {
  manifestPath: string;
  value: string;
  alt: string;
  onClick?: () => void;
  actionLabel?: string;
  inline?: boolean;
}) {
  const [source, setSource] = useState(
    value.startsWith("data:image/") ? value : "",
  );
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [sourceRevision, setSourceRevision] = useState(0);
  const [renderedSize, setRenderedSize] = useState<{ width: number; height: number } | null>(null);
  const metadata = parseImageAssetReference(value);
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
      return () => {
        active = false;
        window.removeEventListener("getgo:quiz-asset-updated", assetUpdated);
      };
    }
    setSource("");
    if (import.meta.env.DEV && inline)
      console.info(`[GetGo Tools][Question review] loading inline asset ${JSON.stringify({ quiz: manifestPath, asset: value })}`);
    void window.getgo
      .readQuizAsset(manifestPath, value)
      .then((result) => {
        if (active) setSource(result);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      window.removeEventListener("getgo:quiz-asset-updated", assetUpdated);
    };
  }, [inline, manifestPath, value]);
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
        minWidth: 0, minHeight: 0 }
    : undefined;
  const imageStyle: CSSProperties | undefined = inline && (requestedWidth || metadata?.originalSize)
    ? { width: requestedWidth, maxHeight: "none", ...(metadata?.width && metadata?.height
        ? { aspectRatio: `${metadata.width} / ${metadata.height}`, objectFit: "fill" as const } : {}) }
    : !inline && style && displaySize ? { width: "100%", height: "auto",
        aspectRatio: `${displaySize.width} / ${displaySize.height}`, objectFit: "fill", maxHeight: "none" } : undefined;
  const content = <>
    {source && <img
      key={sourceRevision}
      src={source}
      alt={alt}
      style={imageStyle}
      className={loaded ? "is-loaded" : ""}
      onLoad={(event) => {
        setRenderedSize({
          width: event.currentTarget.naturalWidth,
          height: event.currentTarget.naturalHeight,
        });
        setLoaded(true);
      }}
    />}
    {(!source || !loaded) && <span className="mini-spinner" aria-label={`Loading ${alt}`} />}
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

function PreviewValue({
  manifestPath,
  value,
  alt,
  onImageClick,
  imageActionLabel,
}: {
  manifestPath: string;
  value: unknown;
  alt: string;
  onImageClick?: (value: string) => void;
  imageActionLabel?: string;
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
    />;
  }
  return <MathText value={questionText(value)} markdown renderAssetImage={(reference, imageAlt) =>
    <PreviewAsset manifestPath={manifestPath} value={reference} alt={imageAlt || alt} inline
      onClick={onImageClick ? () => onImageClick(reference) : undefined} actionLabel={imageActionLabel} />
  } />;
}

type EditableGalleryItem = { image: unknown; index: number; inline: boolean };

function EditableImageGallery({ items, editor, manifestPath, altPrefix, onImageClick, imageActionLabel, canInsertInline, onChoose, onProperties, onInsertInline, onEditLabel, onDelete, onAdd }: {
  items: EditableGalleryItem[];
  editor?: QuestionPreviewEditor;
  manifestPath: string;
  altPrefix: string;
  onImageClick?: (value: string) => void;
  imageActionLabel?: string;
  canInsertInline: boolean;
  onChoose?(index: number): void;
  onProperties?(item: EditableGalleryItem & { image: string }): void;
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
        <PreviewValue manifestPath={manifestPath} value={image} alt={`${altPrefix} ${position + 1}`}
          onImageClick={onImageClick} imageActionLabel={imageActionLabel} />
        {typeof image === "string" && imageAssetLabel(image) && <span className="question-preview-image-label">{imageAssetLabel(image)}</span>}
        {editor && <ActionMenu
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
            ...(!inline && onInsertInline && editor.labels.insertInlineImage && asset
              ? [{ id: "insert-inline-image", label: editor.labels.insertInlineImage, icon: ImagePlus, disabled: !canInsertInline, onSelect: () => onInsertInline(asset) }]
              : []),
            ...(!inline && onEditLabel && asset ? [{ id: "edit-label", label: editor.labels.editImageLabel, icon: Tag, onSelect: () => onEditLabel(index) }] : []),
            ...(!inline && onDelete ? [{ id: "delete-image", label: editor.labels.deleteImage, icon: Trash2, color: "danger", onSelect: () => onDelete(index) } as const] : []),
          ]}
        />}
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

function CorrectAnswerPreview({ value, unit, answerType, manifestPath, label }: {
  value: unknown;
  unit?: unknown;
  answerType?: unknown;
  manifestPath: string;
  label: string;
}) {
  const imageValue = imageAnswerPreviewValue(answerType, value);
  return (
    <div className={`question-preview-correct-answer${imageValue ? " is-image-answer" : ""}`}>
      <div className="question-preview-correct-answer-content">
        <span>{label}:</span>
        {imageValue
          ? <PreviewValue manifestPath={manifestPath} value={imageValue} alt={label} />
          : <strong>{questionText(value)}{unit ? ` ${String(unit)}` : ""}</strong>}
      </div>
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
}: QuestionPreviewProps) {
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
    const node = document.createTextNode(`![${label}](${reference})`);
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    if (field === "explanation") editor.onExplanationChange(language, element.innerText);
    else editor.onQuestionTextChange(language, element.innerText);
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
  const isMultipleAnswer = question.answer?.type === "multiple_answer";
  const showEnglish = supportedLanguages.includes("en");
  const showVietnamese = supportedLanguages.includes("vi");
  const englishExplanation = questionText(question.explanation?.en);
  const vietnameseExplanation = questionText(question.explanation?.vi);
  const explanationImageEntries = (Array.isArray(question.explanation?.images) ? question.explanation.images as unknown[] : [])
    .map((image, index) => ({ image, index }))
    .filter((entry): entry is { image: string; index: number } => typeof entry.image === "string");
  const explanationInlineReferences = [englishExplanation, vietnameseExplanation].flatMap(inlineImageAssetReferences);
  const explanationInlineAssets = new Set(explanationInlineReferences.map(imageAssetPath));
  // Outside edit mode, don't show an image twice when it is already placed inline in the text.
  const explanationImages = explanationImageEntries
    .filter(entry => editor || !explanationInlineAssets.has(imageAssetPath(entry.image)))
    .map(entry => entry.image);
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
  const inlineAssets = new Set(
    [localizedText.primary, localizedText.secondary].filter(Boolean)
      .flatMap(value => inlineImageAssetReferences(String(value))).map(imageAssetPath),
  );
  const bodyImages = question.image_datas ?? [];
  const questionImages = bodyImages.filter(image =>
    editor || typeof image !== "string" || !inlineAssets.has(imageAssetPath(image)));
  const listedAssets = new Set(bodyImages.filter((image): image is string => typeof image === "string").map(imageAssetPath));
  const inlineOnly = editor?.onEditImageProperties ? inlineReferences.filter(reference => {
    const asset = imageAssetPath(reference);
    if (listedAssets.has(asset)) return false;
    listedAssets.add(asset);
    return true;
  }) : [];
  const hasExplanation =
    (showEnglish && englishExplanation.trim().length > 0) ||
    showVietnameseExplanation ||
    explanationImages.length > 0;
  const explanationContent = hasExplanation ? <>
    {showEnglish && englishExplanation.trim() && (editor
      ? <InlineEditableText className="question-preview-explanation-text" value={englishExplanation} label={editor.labels.englishExplanation} onChange={(value) => editor.onExplanationChange("en", value)} onCaret={explanationCaretHandler ? (element, range) => explanationCaretHandler({ language: "en", element, range }) : undefined} renderAssetImage={(reference, alt) => <PreviewAsset manifestPath={manifestPath} value={reference} alt={alt} inline />} />
      : <div className="question-preview-explanation-text"><MathText value={englishExplanation} markdown renderAssetImage={(reference, alt) => <PreviewAsset manifestPath={manifestPath} value={reference} alt={alt} inline />} /></div>
    )}
    {showVietnameseExplanation && (editor
      ? <InlineEditableText className={showEnglish && englishExplanation.trim() ? "question-preview-explanation-text question-preview-translation" : "question-preview-explanation-text"} value={vietnameseExplanation} label={editor.labels.vietnameseExplanation} onChange={(value) => editor.onExplanationChange("vi", value)} onCaret={explanationCaretHandler ? (element, range) => explanationCaretHandler({ language: "vi", element, range }) : undefined} renderAssetImage={(reference, alt) => <PreviewAsset manifestPath={manifestPath} value={reference} alt={alt} inline />} />
      : (
      <div className={showEnglish && englishExplanation.trim()
        ? "question-preview-explanation-text question-preview-translation"
        : "question-preview-explanation-text"}
      >
        <MathText value={vietnameseExplanation} markdown renderAssetImage={(reference, alt) => <PreviewAsset manifestPath={manifestPath} value={reference} alt={alt} inline />} />
      </div>
      ))}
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
  return (
    <div className={`question-preview is-choice-layout-${choiceLayout} is-density-${density}${editor ? " is-editing" : ""}`}>
      <div className="question-preview-content">
        {heading && <div className="question-preview-heading">{heading}</div>}
        <LocalizedPreviewText
          manifestPath={manifestPath}
          textEn={question.text_en}
          textVn={question.text_vn}
          supportedLanguages={supportedLanguages}
          editor={editor}
          onQuestionCaret={editor?.labels.insertInlineImage ? rememberQuestionCaret : undefined}
        />
        {(Boolean(questionImages.length) || editor) && <EditableImageGallery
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
          onInsertInline={(reference) => insertInlineImage(reference, "question")}
          onEditLabel={editor?.onEditQuestionImageLabel}
          onDelete={!editor || (editor.allowImageCollectionChanges === false && editor.allowImageDeletion !== true) ? undefined : editor.onDeleteQuestionImage}
          onAdd={editor && editor.allowImageCollectionChanges !== false ? editor.onAddQuestionImage : undefined}
        />}
        {inputParts.length ? (
          <div className="question-preview-multiple-inputs">
            {inputParts.map((part, index) => (
              <section className="question-preview-input-part" key={index}>
                <LocalizedPreviewText
                  manifestPath={manifestPath}
                  textEn={indexedPartText(part.question_en, index)}
                  textVn={indexedPartText(part.question_vn, index)}
                  supportedLanguages={supportedLanguages}
                />
                <CorrectAnswerPreview
                  value={Array.isArray(part.correct)
                    ? part.correct.map(String).join(typeof part.separator === "string" ? ` ${part.separator} ` : "; ")
                    : part.correct ?? correct[index] ?? ""}
                  unit={part.unit}
                  manifestPath={manifestPath}
                  label={part.type === "multiple_answer" || Array.isArray(part.correct)
                    ? previewCopy.acceptedAnswers
                    : previewCopy.correctAnswer}
                />
              </section>
            ))}
          </div>
        ) : isMultipleAnswer ? (
          <CorrectAnswerPreview manifestPath={manifestPath} label={previewCopy.acceptedAnswers} value={correct.join(
            typeof question.answer.separator === "string" && question.answer.separator
              ? ` ${question.answer.separator} `
              : "; ",
          )} />
        ) : choices.length ? (
          <div className="question-preview-choices">
            {choices.map(([label, value]) => {
              const otherChoice = label === question.answer.otherChoiceKey;
              const imageChoice = typeof value === "string" && (value.startsWith("asset:") || value.startsWith("data:image/"));
              const inlineImageChoice = typeof value === "string" && inlineImageAssetReferences(value).length > 0;
              const editableChoice = Boolean(editor && !imageChoice && !inlineImageChoice && (editor.canEditChoice?.(label, value) ?? true));
              const showChoiceMenu = Boolean(editor && (imageChoice || editor.allowChoiceStateChanges !== false));
              const canPickChoiceImage = imageChoice || (!otherChoice && editor?.allowChoiceStateChanges !== false);
              const choiceValue = otherChoice ? value : formatAuthoringChoice(question.answer, value);
              const unit = otherChoice ? undefined : question.answer.unit;
              const displayChoice = choiceDisplayValue(choiceValue, unit);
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
                /> : <>
                  <PreviewValue manifestPath={manifestPath} value={displayChoice.value} alt={`Choice ${label}`} onImageClick={onImageClick} imageActionLabel={imageActionLabel} />
                  {displayChoice.trailingUnit ? ` ${displayChoice.trailingUnit}` : ""}
                </>}{editableChoice && unit && <span className="question-preview-choice-unit"> {String(unit)}</span>}</div>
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
                    ...(imageChoice && editor.allowChoiceStateChanges !== false ? [{ id: "change-to-value", label: editor.labels.changeChoiceToValue, icon: Type, onSelect: () => editor.onChoiceChange(label, "") }] : []),
                    ...(editor.allowChoiceStateChanges === false ? [] : [
                      { id: "correct", label: editor.labels.setCorrectChoice, icon: CheckCircle2, trailingIcon: correct.includes(label) ? Check : undefined, onSelect: () => editor.onSetCorrectChoice(label) },
                      { id: "other", label: otherChoice ? editor.labels.clearOtherChoice : editor.labels.setOtherChoice, icon: Asterisk, trailingIcon: otherChoice ? Check : undefined, onSelect: () => editor.onSetOtherChoice(otherChoice ? undefined : label) },
                    ]),
                  ]}
                />}
              </div>
              );
            })}
          </div>
        ) : (
          <CorrectAnswerPreview
            value={question.answer?.correct}
            unit={question.answer?.unit}
            answerType={question.answer?.type}
            manifestPath={manifestPath}
            label={previewCopy.correctAnswer}
          />
        )}
        {question.answer?.solutionRequired === true && (
          <div className="question-preview-solution-status">
            <span>{previewCopy.solutionField}</span>
            <strong>{previewCopy.solutionRequiredState}</strong>
          </div>
        )}
        {hasExplanation && (explanationPreferenceKey && !editor
          ? <AccordionSection className="question-preview-explanation-disclosure" variant="inline" title={previewCopy.explanation} expanded={false} preferenceKey={explanationPreferenceKey}>
              {explanationContent}
            </AccordionSection>
          : <section className="question-preview-explanation"><strong>Explanation</strong>{explanationContent}</section>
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

export function QuestionReviewPreview(props: Omit<QuestionPreviewProps, "choiceLayout" | "density">) {
  return <QuestionPreview {...props} choiceLayout="horizontal" density="compact" />;
}
