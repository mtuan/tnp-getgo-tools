import { answerText, isItemAnswer } from "@tnp/getgo-logics/domain";
import { useEffect, useState } from "react";
import { Plus, Zap } from "lucide-react";
import { answerTypeDefinitions, staticAnswerType, type StaticAnswerType } from "../../../features/quiz-editor/domain/answer-types";
import type {
  AppSettings,
  ContestQuizQuestionRecord,
  QuestionFeedback as Feedback,
} from "../../../shared/domain/models";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { answerDetailsComponents, type EditableAnswer } from "./answer-details";
import { Form, type FormSchema } from "../../../shared/ui/Form";
import { Button } from "../../../shared/ui/Button";
import { AccordionSection } from "../../../shared/ui/Accordion";
import { QuestionPreview } from "../../../shared/ui/QuestionPreview";
import { questionService } from "./question-service";
import { QuestionFeedback } from "./QuestionFeedback";
import { QuestionSourcePanel } from "./QuestionSourcePanel";
import { normalizeLegacyMultipleAnswer } from "../domain/legacy-multiple-answer";

const answerOf = (record: ContestQuizQuestionRecord): EditableAnswer =>
  record.answer &&
  typeof record.answer === "object" &&
  !Array.isArray(record.answer)
    ? (record.answer as EditableAnswer)
    : { type: "input", correct: "", inputType: "number" };

export function StaticQuestionEditor({
  record,
  manifestPath,
  supportedLanguages,
  onChange,
  onFeedbackSave,
  showPreview = true,
  locale = "en",
}: {
  record: ContestQuizQuestionRecord;
  manifestPath: string;
  supportedLanguages: Array<"en" | "vi">;
  onChange(record: ContestQuizQuestionRecord): void;
  onFeedbackSave(value: Omit<Feedback, "updatedAt"> | null): Promise<void>;
  showPreview?: boolean;
  locale?: AppSettings["locale"];
}) {
  const copy = (locale === "vi" ? vi : en).quizCompare;
  const [preview, setPreview] = useState(() =>
    questionService.loadStatic(record),
  );
  const [expandedPanels, setExpandedPanels] = useState(
    () => new Set(["content", "answer", "explanation", "preview"]),
  );
  const panelExpanded = (id: string) => expandedPanels.has(id);
  const setPanelExpanded = (id: string, expanded: boolean) => {
    setExpandedPanels((current) => {
      const next = new Set(current);
      if (expanded) next.add(id);
      else next.delete(id);
      return next;
    });
  };
  const storedAnswer = answerOf(record);
  const answer = normalizeLegacyMultipleAnswer(storedAnswer);
  const explanation =
    record.explanation &&
    typeof record.explanation === "object" &&
    !Array.isArray(record.explanation)
      ? (record.explanation as Record<string, unknown>)
      : {};
  // A new pick-in-order answer is stored once its items are complete.
  const [startingOrder, setStartingOrder] = useState(false);
  const answerType: StaticAnswerType = startingOrder || isItemAnswer(answer) ? "order" : staticAnswerType(
    answer.type,
    Boolean(answer.choices && Object.keys(answer.choices).length),
  );
  const AnswerDetails = answerDetailsComponents[answerType];
  useEffect(() => {
    if (answer !== storedAnswer) onChange({ ...record, answer });
  }, [answer, onChange, record, storedAnswer]);
  useEffect(() => setPreview(questionService.loadStatic(record)), [record]);
  const regeneratePreview = async () => {
    if (!record.advancedDynamic) {
      setPreview((current) =>
        questionService.loadStatic(record, true, current.question),
      );
      return;
    }
    try {
      setPreview(await questionService.generateDynamic(record));
    } catch (cause) {
      console.error("[GetGo Tools][Static preview][dynamic generation failed]", {
        questionNo: String(record.question_no),
        cause,
      });
    }
  };
  const values = {
    category: record.category,
    text_en: record.text_en,
    text_vn: record.text_vn,
    explanation_en: explanation.en,
    explanation_vi: explanation.vi,
    answer_type: answerType,
    solution_required: answer.solutionRequired === true,
    prompt_en: answer.prompt_en,
    prompt_vn: answer.prompt_vn,
    question_images: Array.isArray(record.image_datas) ? record.image_datas : [],
    explanation_images: Array.isArray(explanation.images) ? explanation.images : [],
  };
  const contentFields: FormSchema[] = [
    ...(supportedLanguages.includes("en") ? [
      { name: "text_en", label: copy.englishField, type: "textarea", autoCompact: true, maxLines: 8 },
    ] satisfies FormSchema[] : []),
    ...(supportedLanguages.includes("vi") ? [{
      name: "text_vn",
      label: copy.vietnameseField,
      type: "textarea",
      autoCompact: true,
      maxLines: 8,
    }] satisfies FormSchema[] : []),
    { name: "category", label: copy.typeField, type: "text" },
    {
      name: "question_images",
      label: copy.questionImages,
      type: "asset-list",
      manifestPath,
      suggestedName: `question-${record.question_no}`,
      itemLabel: copy.questionImageLabel,
      addLabel: copy.newQuestionImage,
    },
  ];
  const explanationFields: FormSchema[] = [
    ...(supportedLanguages.includes("en") ? [{
      name: "explanation_en",
      label: copy.englishField,
      type: "textarea",
      autoCompact: true,
      maxLines: 6,
    }] satisfies FormSchema[] : []),
    ...(supportedLanguages.includes("vi") ? [{
      name: "explanation_vi",
      label: copy.vietnameseField,
      type: "textarea",
      autoCompact: true,
      maxLines: 6,
    }] satisfies FormSchema[] : []),
    {
      name: "explanation_images",
      label: copy.explanationImages,
      type: "asset-list",
      manifestPath,
      suggestedName: `question-${record.question_no}-explanation`,
      itemLabel: copy.explanationImageLabel,
      addLabel: copy.newExplanationImage,
    },
  ];
  const answerTypeFields: FormSchema[] = [{
    name: "answer_type",
    label: copy.typeField,
    type: "select",
    options: answerTypeDefinitions.map((definition) => ({
      value: definition.id,
      label: definition.id === "input"
        ? copy.answerTypeInput
        : definition.id === "multiple_input"
          ? copy.answerTypeNested
          : definition.id === "multiple_answer"
            ? copy.answerTypeMultiple
          : definition.id === "order"
            ? copy.answerTypeOrder
            : definition.id === "image"
              ? copy.answerTypeImage
              : copy.answerTypeChoice,
    })),
  }];
  // An image answer is a drawing already, and is never marked.
  const answerCopy = (locale === "vi" ? vi : en).inputAnswerEditor;
  const commonAnswerFields: FormSchema[] = [...(answerType === "image" ? [] : [{
    name: "solution_required",
    label: copy.solutionField,
    helper: copy.solutionFieldDescription,
    type: "toggle" as const,
  }]), supportedLanguages.map(language => ({
    name: language === "en" ? "prompt_en" : "prompt_vn",
    label: supportedLanguages.length > 1 ? `${answerCopy.prompt} (${language === "en" ? answerCopy.english : answerCopy.vietnamese})` : answerCopy.prompt,
    helper: answerCopy.promptHint,
    type: "text" as const,
  }))];
  const updateQuestion = (name: string, value: unknown) => {
    if (name === "question_images") {
      onChange({ ...record, image_datas: Array.isArray(value) ? value.map(String) : [] });
      return;
    }
    if (name === "explanation_images") {
      onChange({
        ...record,
        explanation: { ...explanation, images: Array.isArray(value) ? value.map(String) : [] },
      });
      return;
    }
    if (name === "explanation_en" || name === "explanation_vi") {
      onChange({
        ...record,
        explanation: {
          ...explanation,
          [name === "explanation_en" ? "en" : "vi"]: value,
        },
      });
      return;
    }
    if (name === "answer_type") {
      if (value === answerType) return;
      setStartingOrder(value === "order");
      if (value === "order") return;
      const kept = isItemAnswer(answer) ? { ...answer, options: undefined } : answer;
      if (value === "image") {
        const picture = Array.isArray(explanation.images) ? explanation.images[0] : undefined;
        onChange({ ...record, answer: { type: "image", correct: typeof picture === "string" ? picture : "" } });
        return;
      }
      const firstCorrect = answerType === "image" ? ""
        : Array.isArray(answer.correct)
        ? (answer.correct[0] ?? "")
        : typeof answer.correct === "object" ? answerText(answer.correct) : (answer.correct ?? "");
      onChange({
        ...record,
        answer:
          value === "choice"
            ? {
                ...kept,
                type: "choice",
                correct: "",
                choices:
                  answer.choices && Object.keys(answer.choices).length
                    ? answer.choices
                    : {},
                inputs: undefined,
                verify: undefined,
              }
            : value === "multiple_input"
              ? {
                  ...kept,
                  type: "multiple_input",
                  verify: undefined,
                  correct: Array.isArray(answer.correct) && answer.correct.length >= 2 ? answer.correct : ["", ""],
                  choices: undefined,
                  choices_vn: undefined,
                  inputs: answer.inputs && answer.inputs.length >= 2
                    ? answer.inputs
                    : [
                        { question_en: "", inputType: "number" },
                        { question_en: "", inputType: "number" },
                      ],
                }
            : value === "multiple_answer"
              ? {
                  ...kept,
                  type: "multiple_answer",
                  correct: Array.isArray(answer.correct) ? answer.correct : firstCorrect ? [firstCorrect] : [],
                  choices: undefined,
                  choices_vn: undefined,
                  inputs: undefined,
                  inputType: "number",
                  orderRequired: false,
                }
            : {
                ...kept,
                type: "input",
                correct: firstCorrect,
                choices: undefined,
                choices_vn: undefined,
                inputs: undefined,
                verify: undefined,
                inputType:
                  answer.inputType ??
                  "number",
              },
      });
      return;
    }
    if (name === "prompt_en" || name === "prompt_vn") {
      onChange({ ...record, answer: { ...answer, [name]: String(value ?? "").trim() ? String(value) : undefined } });
      return;
    }
    if (name === "solution_required") {
      onChange({ ...record, answer: { ...answer, solutionRequired: value === true } });
      return;
    }
    onChange({ ...record, [name]: value });
  };
  const addMultipleInput = () => {
    const inputs = answer.inputs ?? [];
    const correct = Array.isArray(answer.correct) ? answer.correct.map(String) : [];
    onChange({
      ...record,
      answer: {
        ...answer,
        type: "multiple_input",
        choices: undefined,
        choices_vn: undefined,
        correct: [...correct, ""],
      inputs: [...inputs, {
        question_en: "",
        type: "input",
        inputType: "number",
        }],
      },
    });
  };
  return (
    <div className={`advanced-question-layout static-question-layout${showPreview ? "" : " is-editor-only"}`}>
      <div className="advanced-question-editors">
        <AccordionSection
          preferenceKey={`static-question:${record.question_no}:content`}
          className="static-question-form-panel"
          title={copy.questionContentPanel}
          description={copy.questionContentDescription}
          expanded={panelExpanded("content")}
          onExpandedChange={(expanded) => setPanelExpanded("content", expanded)}
        >
          <div className="static-question-fields">
            <Form
              fields={contentFields}
              values={values}
              autoFocus
              autoSelectSingleOption={false}
              onChange={updateQuestion}
            />
          </div>
        </AccordionSection>
        <AccordionSection
          preferenceKey={`static-question:${record.question_no}:answer`}
          className="static-question-form-panel"
          title={copy.answerPanel}
          expanded={panelExpanded("answer")}
          onExpandedChange={(expanded) => setPanelExpanded("answer", expanded)}
          actions={answerType === "multiple_input" ? (
            <Button variant="primary" icon={<Plus size={16} />} onClick={addMultipleInput}>
              Add input
            </Button>
          ) : undefined}
          description={
            answerType === "input"
              ? copy.answerInputDescription
              : answerType === "multiple_input"
                ? copy.answerNestedDescription
              : answerType === "multiple_answer"
                ? copy.answerMultipleDescription
              : answerType === "order"
                ? copy.answerOrderDescription
              : answerType === "image"
                ? copy.answerImageDescription
              : copy.answerChoiceDescription
          }
        >
          <div className={`static-question-fields ${answerType === "multiple_input" ? "multiple-input-answer-fields" : ""}`}>
            <Form
              fields={answerTypeFields}
              values={values}
              autoFocus={false}
              autoSelectSingleOption={false}
              onChange={updateQuestion}
            />
            <AnswerDetails
              answer={{
                ...answer,
                type: answerType === "order" ? answer.type : answerType,
                ...(answerType === "input"
                  ? {
                      inputType:
                        answer.inputType ??
                        "number",
                    }
                  : {}),
              }}
              manifestPath={manifestPath}
              questionNo={record.question_no}
              locale={locale}
              supportedLanguages={supportedLanguages}
              onChange={(nextAnswer) =>
                onChange({ ...record, answer: nextAnswer })
              }
            />
            <Form
              fields={commonAnswerFields}
              values={values}
              autoFocus={false}
              autoSelectSingleOption={false}
              onChange={updateQuestion}
            />
          </div>
        </AccordionSection>
        <AccordionSection
          preferenceKey={`static-question:${record.question_no}:explanation`}
          className="static-question-form-panel"
          title={copy.explanationPanel}
          description={copy.explanationDescription}
          expanded={panelExpanded("explanation")}
          onExpandedChange={(expanded) => setPanelExpanded("explanation", expanded)}
        >
          <div className="static-question-fields">
            <Form
              fields={explanationFields}
              values={values}
              autoFocus={false}
              autoSelectSingleOption={false}
              onChange={updateQuestion}
            />
          </div>
        </AccordionSection>
        <QuestionSourcePanel
          preferenceKey={`static-question:${record.question_no}:source`}
          sourceValue={record.source}
          solutionsValue={record.solutions}
          expanded={panelExpanded("source")}
          onExpandedChange={(expanded) => setPanelExpanded("source", expanded)}
        />
      </div>
      {showPreview && <div className="advanced-question-sidebar">
        <AccordionSection
          preferenceKey={`static-question:${record.question_no}:preview`}
          className="question-preview-panel static-question-preview-accordion"
          title={`Question ${record.question_no}`}
          expanded={panelExpanded("preview")}
          onExpandedChange={(expanded) => setPanelExpanded("preview", expanded)}
          actions={
            <span className="question-preview-actions">
              <QuestionFeedback
                feedback={record.feedback}
                onSave={onFeedbackSave}
              />
              <Button
                variant="icon"
                title="Regenerate question"
                aria-label="Regenerate question"
                icon={<Zap size={16} />}
                onClick={() => void regeneratePreview()}
              />
            </span>
          }
        >
          <QuestionPreview
            question={preview.question}
            params={preview.params}
            manifestPath={manifestPath}
            supportedLanguages={supportedLanguages}
            locale={locale}
          />
        </AccordionSection>
      </div>}
    </div>
  );
}
