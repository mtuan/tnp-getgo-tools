import type { DynamicQuestionAiJob, StaticQuestionAnswerResult } from "../../../../shared/domain/models";
import { QuestionAiResultDialog } from "../../../quiz-editor/components/QuestionAiControls";

export function StaticQuestionAiResultDialog({
  locale,
  job,
  responseLabel,
  jsonLabel,
  successSummary,
  operationLabel,
  onClose,
}: {
  locale: "en" | "vi";
  job: DynamicQuestionAiJob;
  responseLabel: string;
  jsonLabel: string;
  successSummary: string;
  operationLabel: string;
  onClose(): void;
}) {
  const startedAt = job.startedAt ?? job.createdAt;
  const finishedAt = job.finishedAt ?? startedAt;
  const durationMs = Math.max(0, Date.parse(finishedAt) - Date.parse(startedAt));
  const result = job.result as StaticQuestionAnswerResult;
  return <QuestionAiResultDialog
    locale={locale}
    operation={operationLabel}
    startedAt={startedAt}
    durationMs={durationMs}
    instructions={job.input.instructions}
    summary={successSummary}
    onClose={onClose}
  >
    {result.aiResponse && <section className="ai-last-attempt-instructions">
      <strong>{responseLabel}</strong>
      <pre>{result.aiResponse}</pre>
    </section>}
    <details open>
      <summary>{jsonLabel}</summary>
      <pre>{JSON.stringify(result, null, 2)}</pre>
    </details>
  </QuestionAiResultDialog>;
}
