import { useEffect, useState, type ReactNode } from "react";
import { RefreshCcw } from "lucide-react";
import type { AppSettings } from "../../../shared/domain/models";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import * as ui from "../../../shared/ui";

const elapsedLabel = (seconds: number) =>
  `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
export function DynamicQuestionAiProcessing({
  label,
  elapsed,
  onCancel,
  cancelLabel = "Cancel",
}: {
  label: string;
  elapsed: number;
  onCancel?(): void;
  cancelLabel?: string;
}) {
  return <div className="ai-generator-processing">
    <span className="mini-spinner" />
    <strong>{label}</strong>
    <time>{elapsedLabel(elapsed)}</time>
    {onCancel && <ui.Button color="danger" onClick={onCancel}>{cancelLabel}</ui.Button>}
  </div>;
}
export function useAiCommandModifier() {
  const [commandHeld, setCommandHeld] = useState(false);
  useEffect(() => {
    const updateModifier = (event: KeyboardEvent) => setCommandHeld(event.metaKey);
    const clearModifier = () => setCommandHeld(false);
    window.addEventListener("keydown", updateModifier);
    window.addEventListener("keyup", updateModifier);
    window.addEventListener("blur", clearModifier);
    return () => {
      window.removeEventListener("keydown", updateModifier);
      window.removeEventListener("keyup", updateModifier);
      window.removeEventListener("blur", clearModifier);
    };
  }, []);
  return [commandHeld, setCommandHeld] as const;
}

export function QuestionAiResultDialog({ locale, operation, startedAt, durationMs, instructions, summary,
  error, detail, onClose, onRetry, children }: {
  locale: AppSettings["locale"];
  operation: string;
  startedAt: string;
  durationMs: number;
  instructions: string;
  summary: string;
  error?: string;
  detail?: string;
  onClose(): void;
  onRetry?(): void;
  children?: ReactNode;
}) {
  const copy = (locale === "vi" ? vi : en).quizCompare;
  return <ui.DialogFrame title={copy.lastAiResult} presentation="modal" busy={false} error={null}
    onClose={onClose} onSubmit={(event) => event.preventDefault()}
    footer={<>
      <ui.Button variant="outline" color="neutral" onClick={onClose}>{copy.aiCloseResult}</ui.Button>
      {onRetry && <ui.Button icon={<RefreshCcw size={16} />} variant="solid" onClick={onRetry}>{copy.retryAiRequest}</ui.Button>}
    </>}>
    <div className="ai-last-attempt-error">
      <section className="ai-last-attempt-summary">
        <strong>{summary}</strong>
        <dl>
          <div><dt>{copy.aiRequestType}</dt><dd>{operation}</dd></div>
          <div><dt>{copy.aiAttemptedAt}</dt><dd>{new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "en-US",
            { dateStyle: "medium", timeStyle: "medium" }).format(new Date(startedAt))}</dd></div>
          <div><dt>{copy.aiProcessingTime}</dt><dd>{(durationMs / 1000).toFixed(1)}s</dd></div>
        </dl>
      </section>
      <section className="ai-last-attempt-instructions">
        <strong>{copy.aiRequestComment}</strong>
        <pre>{instructions || copy.aiRequestNoComment}</pre>
      </section>
      {error && <ui.ErrorFrame message={error} />}
      {detail && <details><summary>{copy.aiErrorDetails}</summary><pre>{detail}</pre></details>}
      {children}
    </div>
  </ui.DialogFrame>;
}
