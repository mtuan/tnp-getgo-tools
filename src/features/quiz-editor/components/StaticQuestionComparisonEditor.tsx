import { useMemo, useState, type ReactNode } from "react";
import type { AppSettings, ContestQuizQuestionRecord, QuestionFeedback } from "../../../shared/domain/models";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import * as ui from "../../../shared/ui";
import { questionContentMatchResult } from "../domain/question-comparison";
import { formatAuthoringChoice, questionService, type GeneratedQuestion } from "./question-service";
import { QuestionMatchDetailsDialog } from "./QuestionMatchDetailsDialog";
import { QuestionMatchIndicator } from "./QuestionMatchIndicator";
import { StaticQuestionEditor } from "./StaticQuestionEditor";

export function StaticQuestionComparisonEditor({
  record,
  dynamicPreview,
  dynamicError,
  manifestPath,
  supportedLanguages,
  locale,
  actions,
  editingDisabled,
  onChange,
}: {
  record: ContestQuizQuestionRecord;
  dynamicPreview: GeneratedQuestion | null;
  dynamicError: string | null;
  manifestPath: string;
  supportedLanguages: Array<"en" | "vi">;
  locale: AppSettings["locale"];
  actions?: ReactNode;
  editingDisabled?: boolean;
  onChange(record: ContestQuizQuestionRecord): void;
}) {
  const copy = (locale === "vi" ? vi : en).quizCompare;
  const [detailsOpen, setDetailsOpen] = useState(false);
  const staticPreview = useMemo(() => questionService.loadStatic(record), [record]);
  const matchResult = useMemo(() => dynamicPreview
    ? questionContentMatchResult(
        dynamicPreview.question,
        staticPreview.question,
        formatAuthoringChoice,
      )
    : null, [dynamicPreview, staticPreview.question]);
  const updateFeedback = async (
    feedback: Omit<QuestionFeedback, "updatedAt"> | null,
  ) => {
    const next = { ...record };
    if (feedback) next.feedback = { ...feedback, updatedAt: new Date().toISOString() };
    else delete next.feedback;
    onChange(next);
  };

  return <>
    <div className="advanced-question-layout is-comparison-layout static-question-comparison-layout">
      <div className="advanced-question-editors">
        {actions && <div className="static-question-editor-actions">{actions}</div>}
        <div inert={editingDisabled} style={{ display: "contents" }}>
          <StaticQuestionEditor
            record={record}
            manifestPath={manifestPath}
            supportedLanguages={supportedLanguages}
            showPreview={false}
            locale={locale}
            onChange={onChange}
            onFeedbackSave={updateFeedback}
          />
        </div>
      </div>
      <div className="advanced-question-sidebar">
        <ui.Panel className="question-preview-panel" title={copy.staticPanel}>
          <ui.QuestionPreview
            question={staticPreview.question}
            manifestPath={manifestPath}
            supportedLanguages={supportedLanguages}
            locale={locale}
          />
        </ui.Panel>
      </div>
      <div className="advanced-question-static-sidebar">
        <ui.Panel
          className="question-preview-panel"
          title={<span className="question-match-title">
            <span>{copy.dynamicPanel}</span>
            <QuestionMatchIndicator
              result={matchResult}
              copy={copy}
              onClick={dynamicPreview ? () => setDetailsOpen(true) : undefined}
            />
          </span>}
        >
          {dynamicPreview
            ? <ui.QuestionPreview
                question={dynamicPreview.question}
                params={dynamicPreview.params}
                manifestPath={manifestPath}
                supportedLanguages={supportedLanguages}
                locale={locale}
              />
            : dynamicError
              ? <ui.ErrorFrame message={dynamicError} />
              : <ui.PageLoading label={copy.loading} />}
        </ui.Panel>
      </div>
    </div>
    {detailsOpen && dynamicPreview && <QuestionMatchDetailsDialog
      dynamicQuestion={dynamicPreview.question}
      staticQuestion={staticPreview.question}
      copy={copy}
      onClose={() => setDetailsOpen(false)}
    />}
  </>;
}
