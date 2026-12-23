import { useState, type ReactNode } from "react";
import { AlertTriangle, BookOpenText, Settings, X } from "lucide-react";
import type { ContestQuizQuestionRecord } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import { MathText } from "../../../../shared/ui/MathText";
import { questionService } from "../../../quiz-editor/components/question-service";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";

export type QuestionContextCopy = typeof en.questionContext;

export function questionContextCopy(locale: "en" | "vi"): QuestionContextCopy {
  return (locale === "vi" ? vi : en).questionContext;
}

/** A context question of the quiz, as the settings and chips show it. */
export interface QuizContextOption {
  id: string;
  /** "A", "B", …. */
  letter: string;
  questionNo: ContestQuizQuestionRecord["question_no"];
  /** The context's text, for the hover preview. */
  preview?: string;
}

const newContextOption = "__new__";

function answerOf(record: ContestQuizQuestionRecord): Record<string, unknown> {
  return record.answer && typeof record.answer === "object" && !Array.isArray(record.answer)
    ? record.answer as unknown as Record<string, unknown>
    : {};
}

/**
 * The question header's gear: the question's properties, "Require solution" and the context question it uses (or a
 * new one, added just before it).
 */
export function QuestionSettingsAction({
  record,
  contexts,
  locale,
  disabled,
  onSave,
  onCreateContext,
}: {
  record: ContestQuizQuestionRecord;
  contexts: QuizContextOption[];
  locale: "en" | "vi";
  disabled: boolean;
  onSave(record: ContestQuizQuestionRecord): Promise<void>;
  /** Adds an empty context question before this question; returns its ID. */
  onCreateContext(): Promise<string>;
}) {
  const copy = questionContextCopy(locale);
  const [values, setValues] = useState<ui.FormValues | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = () => {
    setError(null);
    setValues({ solutionRequired: answerOf(record).solutionRequired === true, contextRef: record.contextRef ?? "" });
  };
  const submit = async () => {
    if (!values) return;
    setBusy(true);
    setError(null);
    try {
      const chosen = String(values.contextRef ?? "");
      const contextRef = chosen === newContextOption ? await onCreateContext() : chosen;
      const { solutionRequired: _previous, ...answer } = answerOf(record);
      await onSave({
        ...record,
        answer: (values.solutionRequired === true ? { ...answer, solutionRequired: true } : answer) as ContestQuizQuestionRecord["answer"],
        contextRef: contextRef || undefined,
      });
      setValues(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };
  return <>
    <ui.Button variant="icon" title={copy.settings} aria-label={copy.settings} icon={<Settings size={16} />} disabled={disabled} onClick={open} />
    {values && <ui.DialogFrame presentation="modal" title={copy.settingsTitle.replace("{number}", String(record.question_no))}
      busy={busy} error={error} onClose={() => setValues(null)} onSubmit={() => void submit()}>
      <ui.Form autoFocus={false} values={values} onChange={(name, value) => setValues(current => current ? { ...current, [name]: value } : current)} fields={[{ boxed: true, fields: [
        { name: "solutionRequired", type: "toggle", presentation: "row", label: copy.requireSolution },
        { name: "contextRef", type: "select", presentation: "dropdown", layout: "row", label: copy.contextField, options: [
          { value: "", label: copy.noContext },
          ...contexts.map(context => ({ value: context.id, label: copy.label.replace("{letter}", context.letter) })),
          { value: newContextOption, label: copy.newContext },
        ] },
      ] }]} />
    </ui.DialogFrame>}
  </>;
}

/** A context question's heading: "Context A". */
export function ContextQuestionHeading({ context, locale }: { context: QuizContextOption; locale: "en" | "vi" }): ReactNode {
  return questionContextCopy(locale).label.replace("{letter}", context.letter);
}

/** Above a question's text: the context question it uses, with a jump to it. */
/** At the top of a question's content: one slim, muted line naming its context. Hover shows the context's text;
    click jumps to it. */
export function QuestionContextChip({
  contextRef,
  contexts,
  locale,
  onOpen,
  renderContext,
  onRemove,
}: {
  contextRef: string | undefined;
  contexts: QuizContextOption[];
  locale: "en" | "vi";
  /** Opens or scrolls to the context question: the popover's "Go to context" button. */
  onOpen(context: QuizContextOption): void;
  /** The passage shown in the popover a click opens. */
  renderContext(context: QuizContextOption): ReactNode;
  /** Inline edit: the chip gets a dotted frame and a remove button at its top-right corner (like the LaTeX and table
      components); after a confirm, this unlinks the context from the draft. */
  onRemove?(): void;
}): ReactNode {
  if (!contextRef) return null;
  const copy = questionContextCopy(locale);
  const context = contexts.find(item => item.id === contextRef);
  const label = context ? copy.label.replace("{letter}", context.letter) : contextRef;
  const removeButton = onRemove && <ui.Popover label={copy.removeTitle.replace("{label}", label)} className="ui-confirm-popover" width={340}
    trigger={props => <ui.TableActionButton {...props} variant="icon" color="neutral" className="question-context-remove question-preview-image-menu"
      tabIndex={-1} icon={<X />} aria-label={copy.remove} title={copy.remove} />}>
    {({ close }) => <div className="ui-confirm-popover-content">
      <div className="ui-confirm-popover-message">
        <i><AlertTriangle aria-hidden="true" /></i>
        <div><strong>{copy.removeTitle.replace("{label}", label)}</strong><p>{copy.removeConfirm.replace("{label}", label)}</p></div>
      </div>
      <div className="ui-confirm-popover-actions">
        <ui.Button variant="text" color="neutral" onClick={() => close(true)}>{copy.cancel}</ui.Button>
        <ui.Button icon={<X />} variant="solid" color="danger" onClick={() => { close(); onRemove(); }}>{copy.removeAction}</ui.Button>
      </div>
    </div>}
  </ui.Popover>;
  if (!context) return <p className={`question-context-line is-missing${onRemove ? " is-editing" : ""}`}>
    {onRemove ? <span className="question-context-frame">{copy.missing.replace("{id}", contextRef)}{removeButton}</span> : copy.missing.replace("{id}", contextRef)}
  </p>;
  const content = <><BookOpenText size={13} aria-hidden="true" />{label}</>;
  // Every tab: a click shows the passage in a popover, with a button that opens the context question itself.
  const chip = <ui.Popover label={label} className="question-context-popover" width={480}
      trigger={props => <button type="button" {...props} title={context.preview || label} aria-label={label}>{content}</button>}>
      {({ close }) => <>
        <div className="question-context-popover-body">{renderContext(context)}</div>
        <div className="question-context-popover-actions">
          <ui.Button variant="outline" icon={<BookOpenText size={14} />} onClick={() => { close(); onOpen(context); }}>
            {copy.openContext}
          </ui.Button>
        </div>
      </>}
    </ui.Popover>;
  return <p className={`question-context-line${onRemove ? " is-editing" : ""}`}>
    {onRemove ? <span className="question-context-frame">{chip}{removeButton}</span> : chip}
  </p>;
}

/** A context's words for the hover preview: its text, or the words printed in its picture. */
export function contextPreviewText(record: ContestQuizQuestionRecord, locale: "en" | "vi"): string {
  const shown = locale === "vi" && record.text_vn ? record.text_vn : record.text_en;
  const { en = "", vi = "" } = record.contextTranscript ?? {};
  return String(shown || (locale === "vi" && vi ? vi : en));
}

/** On a context shown as a picture: the words in it, which the AI reads and players do not see as text. */
export function ContextTranscriptChip({ transcript, supportedLanguages, locale }: {
  transcript: ContestQuizQuestionRecord["contextTranscript"];
  supportedLanguages: Array<"en" | "vi">;
  locale: "en" | "vi";
}): ReactNode {
  if (!transcript) return null;
  const copy = questionContextCopy(locale);
  const passage = (language: "en" | "vi") => transcript[language]?.trim()
    ? <MathText value={transcript[language]} markdown spacedLines />
    : supportedLanguages.includes(language) && <p>{language === "en" ? copy.transcriptMissingEnglish : copy.transcriptMissingVietnamese}</p>;
  return <p className="question-context-line">
    <ui.Popover label={copy.transcript} className="question-context-popover" width={480}
      trigger={props => <button type="button" {...props} title={copy.transcriptNote}><BookOpenText size={13} aria-hidden="true" />{copy.transcript}</button>}>
      {() => <div className="question-context-popover-body">
        <p>{copy.transcriptNote}</p>
        {passage("en")}
        <div className="question-preview-translation">{passage("vi")}</div>
      </div>}
    </ui.Popover>
  </p>;
}

/** A context question's passage (text and images, no answer), as shown in the context chip's popover. */
export function ContextPassagePreview({ record, manifestPath, supportedLanguages, locale }: {
  record: ContestQuizQuestionRecord | undefined;
  manifestPath: string;
  supportedLanguages: Array<"en" | "vi">;
  locale: "en" | "vi";
}): ReactNode {
  if (!record) return null;
  return <ui.QuestionReviewPreview hideAnswer question={questionService.loadStatic(record).question}
    manifestPath={manifestPath} supportedLanguages={supportedLanguages} locale={locale} />;
}
