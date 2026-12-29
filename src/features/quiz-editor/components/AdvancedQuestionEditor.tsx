import { QuestionHeading } from "./QuestionHeading";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, Copy, History, RotateCcw, Zap } from "lucide-react";
import { QuizTsService } from "@tnp/getgo-logics/authoring";
import type {
  AppSettings,
  ContestQuizQuestionRecord,
  QuestionFeedback as Feedback,
} from "../../../shared/domain/models";
import { QuizCodeEditor } from "./QuizCodeEditor";
import { AiHistoryDrawer } from "./AiHistoryDrawer";
import { DynamicQuestionAi } from "./DynamicQuestionAi";
import { Button } from "../../../shared/ui/Button";
import { Panel } from "../../../shared/ui/Panel";
import {
  QuestionPreview,
  QuestionReviewPreview,
  questionText as text,
  type RuntimeQuestion,
} from "../../../shared/ui/QuestionPreview";
import {
  DEFAULT_EXPLANATION_GENERATOR_TS,
  dynamicEditorModelEnvelope,
  dynamicEditorValueFromModel,
  originParamsEditorSource,
  originParamsValueFromEditor,
  quizSharedEditorContext,
  questionHasDynamicParams,
} from "../domain/question-dynamics";
import {
  generationErrorDetail,
  type GenerationErrorDetail,
} from "../domain/generation-error";
import {
  generationPerformance,
  type GenerationPerformance,
} from "../domain/generation-performance";
import { includeOriginalParameterSignatures } from "../domain/generator-signatures";
import { formatAuthoringChoice, questionService } from "./question-service";
import { QuestionFeedback } from "./QuestionFeedback";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { editorModelUri } from "../domain/editor-model-uri";
import { questionContentMatchResult, questionContentDifferences } from "../domain/question-comparison";
import { applyDynamicInlineEdits, dynamicContentIsFixed, setDynamicExplanationImages } from "../domain/dynamic-inline-edit";
import { QuestionTestButton } from "./QuestionTestButton";
import { QuestionMatchIndicator } from "./QuestionMatchIndicator";
import { QuestionMatchDetailsDialog } from "./QuestionMatchDetailsDialog";
import { QuizStaticReviewPanel } from "../../topics/pages/quiz-manager/QuizStaticReviewPanel";
import { QuestionPanelNote } from "./QuestionPanelNote";
import { ResetStaticQuestionAction } from "./ResetStaticQuestionAction";
import {
  rememberAiColumnCollapsed,
  rememberedAiColumnCollapsed,
  rememberedDynamicEditorView,
  rememberDynamicEditorView,
} from "../domain/dynamic-editor-view-preference";

type AdvancedDynamic = NonNullable<ContestQuizQuestionRecord["advancedDynamic"]>;

const SIGNATURE_PROBE_QUESTION = "({}) => {\n  return {} as never\n}";
const GENERATOR_RUNTIME_REVISION = "replace-digit-iterable-v1";

function generatorSourceKey(record: ContestQuizQuestionRecord): string {
  const dynamic = record.advancedDynamic;
  return [
    GENERATOR_RUNTIME_REVISION,
    dynamic?.paramsGeneratorTs ?? "",
    dynamic?.questionGeneratorTs ?? "",
    dynamic?.explanationGeneratorTs ?? "",
    dynamic?.originParamsTs ?? "",
  ].join("\u0000");
}

function recoveringSourceSections(
  source: string,
  dynamic: AdvancedDynamic,
) {
  try {
    return QuizTsService.getTemplateEditorSectionsRecovering(source);
  } catch {
    const fields = [
      ["params", dynamic.paramsGeneratorTs],
      ["question", dynamic.questionGeneratorTs],
      ["origin", dynamic.originParamsTs],
      ["explanation", dynamic.explanationGeneratorTs],
    ] as const;
    return fields.flatMap(([id, value]) => {
      const trimmed = value?.trim();
      if (!trimmed) return [];
      const firstLine = trimmed.split("\n", 1)[0];
      const offset = source.indexOf(firstLine);
      if (offset < 0) return [];
      const startLineNumber = source.slice(0, offset).split("\n").length;
      return [{
        id,
        startLineNumber,
        endLineNumber: startLineNumber + trimmed.split("\n").length - 1,
      }];
    });
  }
}

function synchronizeGeneratorFields(dynamic: AdvancedDynamic): {
  dynamic: AdvancedDynamic;
  failures: Array<{ field: "question" | "explanation"; cause: unknown }>;
} {
  const failures: Array<{
    field: "question" | "explanation";
    cause: unknown;
  }> = [];
  let questionGeneratorTs = dynamic.questionGeneratorTs;
  let explanationGeneratorTs = dynamic.explanationGeneratorTs;

  try {
    const synchronized = QuizTsService.extractTemplateSourceFields(
      QuizTsService.syncQuestionGeneratorSignature(
        QuizTsService.composeTemplateSource({
          paramsGeneratorTs: dynamic.paramsGeneratorTs,
          questionGeneratorTs: dynamic.questionGeneratorTs,
          explanationGeneratorTs: DEFAULT_EXPLANATION_GENERATOR_TS,
          originParamsTs: originParamsValueFromEditor(dynamic.originParamsTs),
        }),
      ),
    );
    questionGeneratorTs = synchronized.questionGeneratorTs;
  } catch (cause) {
    failures.push({ field: "question", cause });
  }

  try {
    const synchronized = QuizTsService.extractTemplateSourceFields(
      QuizTsService.syncQuestionGeneratorSignature(
        QuizTsService.composeTemplateSource({
          paramsGeneratorTs: dynamic.paramsGeneratorTs,
          questionGeneratorTs: SIGNATURE_PROBE_QUESTION,
          explanationGeneratorTs: dynamic.explanationGeneratorTs,
          originParamsTs: originParamsValueFromEditor(dynamic.originParamsTs),
        }),
      ),
    );
    explanationGeneratorTs = synchronized.explanationGeneratorTs
      ?? dynamic.explanationGeneratorTs;
  } catch (cause) {
    failures.push({ field: "explanation", cause });
  }

  const withOriginalParameters = includeOriginalParameterSignatures({
    ...dynamic,
    questionGeneratorTs,
    explanationGeneratorTs,
  });
  return {
    dynamic: {
      ...dynamic,
      ...withOriginalParameters,
    },
    failures,
  };
}

export function AdvancedQuestionEditor({
  record,
  path,
  manifestPath,
  context,
  locale,
  quizSharedCode = "",
  supportedLanguages,
  onChange,
  onSave,
  onSaveStatic,
  onReloadStatic,
  onResetStatic,
  onSavePanelNote,
  onToggleStaticReviewed,
  staticReviewPending = false,
  onFeedbackSave,
  layout = "default",
  originalPreviewRevision = 0,
  codeRevision = 0,
  aiPromptless = false,
  aiConversationDefaultOpen = false,
  aiConversationExclusive = false,
  aiLeadingActions,
  aiTrailingActions,
  dynamicHeaderActions,
  dynamicMenuActions,
  staticSyncAction,
  previewBadge,
  aiRoute,
  onAiDraftJobChange,
  onDiscardAiDraft,
  aiReviewActions,
}: {
  record: ContestQuizQuestionRecord;
  path: string;
  manifestPath: string;
  context: Record<string, unknown>;
  locale: AppSettings["locale"];
  quizSharedCode?: string;
  supportedLanguages: Array<"en" | "vi">;
  onChange(record: ContestQuizQuestionRecord): void;
  onSave(): void;
  onSaveStatic?(record: ContestQuizQuestionRecord): Promise<void>;
  onReloadStatic?(): Promise<void>;
  onResetStatic?(): Promise<void>;
  onSavePanelNote?(stage: "static" | "dynamic", note: string): Promise<void>;
  onToggleStaticReviewed?(): void;
  staticReviewPending?: boolean;
  onFeedbackSave?(value: Omit<Feedback, "updatedAt"> | null): Promise<void>;
  layout?: "default" | "comparison";
  originalPreviewRevision?: number;
  codeRevision?: number;
  aiPromptless?: boolean;
  aiConversationDefaultOpen?: boolean;
  aiConversationExclusive?: boolean;
  aiLeadingActions?: ReactNode;
  aiTrailingActions?: ReactNode;
  dynamicHeaderActions?: ReactNode;
  /** ActionMenuAction components for the Dynamic card's menu. */
  dynamicMenuActions?: ReactNode;
  /** The Static card's "ignore when syncing" action. */
  staticSyncAction?: ReactNode;
  /** Shown above the dynamic preview, such as the chip of the shared context the question uses. */
  previewBadge?: ReactNode;
  aiRoute?: string;
  onDiscardAiDraft?(): Promise<void>;
  aiReviewActions?: { reset(): Promise<boolean>; verify(): Promise<boolean> };
  onAiDraftJobChange?(jobId: string, previous: ContestQuizQuestionRecord): void;
}) {
  const Preview = layout === "comparison" ? QuestionReviewPreview : QuestionPreview;
  const compareCopy = (locale === "vi" ? vi : en).quizCompare;
  const [errors, setErrors] = useState<GenerationErrorDetail[]>([]);
  const [errorSourceKey, setErrorSourceKey] = useState<string | null>(null);
  const [generatedPreview, setPreview] = useState<{
    question: RuntimeQuestion;
    params: Record<string, unknown>;
  }>(() => ({
    question: questionService.loadStatic(record).question,
    params: { __dynamic: true },
  }));
  const [previewPerformance, setPreviewPerformance] =
    useState<GenerationPerformance>();
  const [previewMode, setPreviewMode] = useState<"original" | "random" | null>(null);
  const generatedQuestionRef = useRef<string | number | null>(null);
  const previewGenerationRef = useRef(0);
  const originalPreviewRevisionRef = useRef(originalPreviewRevision);
  const latestRecordRef = useRef(record);
  const pendingDynamicChangeRef = useRef(false);
  const editedSignatureSourcesRef = useRef(new Set<"params" | "origin">());
  const signatureSyncTimerRef = useRef<number | null>(null);
  const codeRevisionRef = useRef(codeRevision);
  const latestRecord = latestRecordRef.current;
  if (
    codeRevisionRef.current !== codeRevision
    || String(latestRecord.question_no) !== String(record.question_no)
  ) {
    codeRevisionRef.current = codeRevision;
    latestRecordRef.current = record;
    pendingDynamicChangeRef.current = false;
    editedSignatureSourcesRef.current.clear();
  } else if (
    !pendingDynamicChangeRef.current ||
    JSON.stringify(latestRecord.advancedDynamic) ===
      JSON.stringify(record.advancedDynamic)
  ) {
    latestRecordRef.current = record;
    pendingDynamicChangeRef.current = false;
  }
  const [dynamicEditorView, setDynamicEditorView] = useState(() =>
    rememberedDynamicEditorView(aiConversationDefaultOpen ? "ai" : "code"));
  const aiConversationOpen = aiPromptless && dynamicEditorView === "ai";
  const toggleAiConversation = () => {
    const next = aiConversationOpen ? "code" : "ai";
    rememberDynamicEditorView(next);
    setDynamicEditorView(next);
  };
  const [aiColumnCollapsedChoice, setAiColumnCollapsed] = useState(rememberedAiColumnCollapsed);
  const aiColumnCollapsed = aiConversationExclusive && aiColumnCollapsedChoice;
  const toggleAiColumn = () => {
    rememberAiColumnCollapsed(!aiColumnCollapsed);
    setAiColumnCollapsed(!aiColumnCollapsed);
  };
  const [aiConversationTarget, setAiConversationTarget] = useState<HTMLDivElement | null>(null);
  const [aiHistoryOpen, setAiHistoryOpen] = useState(false);
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [copiedPanel, setCopiedPanel] = useState<string | null>(null);
  const [editorRepairRevision, setEditorRepairRevision] = useState(0);
  const toast = ui.useToast();
  const [expandedCodePanels, setExpandedCodePanels] = useState<Set<string>>(
    () => new Set(["params", "question", "explanation", "origin"]),
  );
  const updateField = (
    key:
      | "paramsGeneratorTs"
      | "questionGeneratorTs"
      | "explanationGeneratorTs"
      | "originParamsTs",
    value: string,
  ) => {
    const latest = latestRecordRef.current;
    const persistedValue = key === "originParamsTs"
      ? value
      : dynamicEditorValueFromModel(value);
    const next = {
      ...latest,
      advancedDynamic: { ...latest.advancedDynamic!, [key]: persistedValue },
    };
    latestRecordRef.current = next;
    pendingDynamicChangeRef.current = true;
    if (key === "paramsGeneratorTs") editedSignatureSourcesRef.current.add("params");
    if (key === "originParamsTs") editedSignatureSourcesRef.current.add("origin");
    // A generation error describes one exact source snapshot. Do not leave it
    // visible while the editor is already showing a newer generator.
    setErrors([]);
    setErrorSourceKey(null);
    onChange(next);
    if (key === "paramsGeneratorTs" || key === "originParamsTs") {
      if (signatureSyncTimerRef.current !== null)
        window.clearTimeout(signatureSyncTimerRef.current);
      signatureSyncTimerRef.current = window.setTimeout(() => {
        signatureSyncTimerRef.current = null;
        synchronizeDependentSignatures(`${key}-edited`);
      }, 150);
    }
  };
  const synchronizeDependentSignatures = (trigger = "unknown") => {
    const latest = latestRecordRef.current;
    if (String(latest.question_no) !== String(record.question_no)) {
      return;
    }
    if (!latest.advancedDynamic) {
      return;
    }
    try {
      const synchronized = synchronizeGeneratorFields(latest.advancedDynamic);
      for (const failure of synchronized.failures) {
        console.warn("[GetGo Tools][Question signatures][field failed]", {
          trigger,
          questionNo: String(latest.question_no),
          field: failure.field,
          cause: failure.cause,
        });
      }
      const { questionGeneratorTs, explanationGeneratorTs } = synchronized.dynamic;
      if (
        questionGeneratorTs === latest.advancedDynamic.questionGeneratorTs &&
        explanationGeneratorTs === latest.advancedDynamic.explanationGeneratorTs
      ) {
        return;
      }
      const next = {
        ...latest,
        advancedDynamic: {
          ...latest.advancedDynamic,
          questionGeneratorTs,
          explanationGeneratorTs,
        },
      };
      latestRecordRef.current = next;
      pendingDynamicChangeRef.current = true;
      onChange(next);
    } catch (cause) {
      console.warn("[GetGo Tools][Question signatures][failed]", {
        trigger,
        questionNo: String(latest.question_no),
        cause,
      });
      /* Incomplete TypeScript is normal while typing; the next edit or blur retries. */
    }
  };
  const generateButton = ui.useGenerateShortcut();
  const generate = async (original = false) => {
    const generation = ++previewGenerationRef.current;
    const startedAt = performance.now();
    setComparisonOpen(false);
    setPreviewMode(null);
    try {
      const generated = await questionService.generateDynamic(
        latestRecordRef.current,
        original,
        quizSharedCode,
      );
      if (generation !== previewGenerationRef.current) return;
      setPreview({
        question: generated.question,
        params: generated.params ?? {},
      });
      setPreviewMode(original ? "original" : "random");
      setPreviewPerformance(generationPerformance(performance.now() - startedAt));
      setErrors([]);
      setErrorSourceKey(null);
    } catch (cause) {
      if (generation !== previewGenerationRef.current) return;
      console.error("[GetGo Tools][Question preview][generation failed]", {
        mode: original ? "original" : "random",
        questionNo: String(latestRecordRef.current.question_no),
        cause,
      });
      const latest = latestRecordRef.current;
      let sourceContext;
      if (latest.advancedDynamic) {
        const source = QuizTsService.composeTemplateSource(latest.advancedDynamic);
        try {
          sourceContext = {
            source,
            sections: recoveringSourceSections(source, latest.advancedDynamic),
          };
        } catch {
          /* Keep the original error when even structural recovery is impossible. */
        }
      }
      setErrors([generationErrorDetail(cause, sourceContext)]);
      setErrorSourceKey(generatorSourceKey(latestRecordRef.current));
    }
  };
  useEffect(() => () => {
    previewGenerationRef.current += 1;
    if (signatureSyncTimerRef.current !== null)
      window.clearTimeout(signatureSyncTimerRef.current);
  }, [path]);
  useEffect(() => {
    const generationKey = `${layout}:${path}:${String(record.question_no)}`;
    if (generatedQuestionRef.current === generationKey) return;
    generatedQuestionRef.current = generationKey;
    setComparisonOpen(false);
    setAiHistoryOpen(false);
    setPreviewPerformance(undefined);
    void generate(layout === "comparison");
  }, [layout, path, record.question_no]);
  useEffect(() => {
    if (originalPreviewRevisionRef.current === originalPreviewRevision) return;
    originalPreviewRevisionRef.current = originalPreviewRevision;
    void generate(true);
  }, [originalPreviewRevision]);
  const panelCopy = {
    params: {
      title: "Parameters generator",
      description: "Generate randomized values used by the question.",
    },
    question: {
      title: "Question generator",
      description:
        "Build the localized question and answer from generated parameters.",
    },
    explanation: {
      title: "Explanation generator",
      description: "Explain the generated answer in English and Vietnamese.",
    },
    origin: {
      title: "Original parameters",
      description:
        "Validate the template using the source question's original values.",
    },
  };
  // Local Monaco edits reach the draft ref synchronously. Use that source while
  // the parent draft update is rendering so focus transitions never rebuild the
  // dependent editors from the previous parameter signature.
  const editorDynamic = latestRecordRef.current.advancedDynamic;
  const currentGeneratorSourceKey = generatorSourceKey(latestRecordRef.current);
  const currentErrors = errorSourceKey === currentGeneratorSourceKey ? errors : [];
  const staticQuestion = questionService.loadStatic(record).question;
  const previewIsCurrent = String(generatedPreview.question.question_no) === String(record.question_no);
  const preview = previewIsCurrent ? generatedPreview : { question: staticQuestion, params: {} };
  const paramsSource = editorDynamic?.paramsGeneratorTs;
  const hasDynamicParams = useMemo(() => questionHasDynamicParams({ paramsGeneratorTs: paramsSource }), [paramsSource]);
  const originalContentMatch = previewIsCurrent && previewMode === "original"
    ? questionContentMatchResult(preview.question, staticQuestion, formatAuthoringChoice)
    : null;
  const editorFields = (
    [
      ["origin", "originParamsTs"],
      ["params", "paramsGeneratorTs"],
      ["question", "questionGeneratorTs"],
      ["explanation", "explanationGeneratorTs"],
    ] as const
  ).map(([id, key]) => {
    const storedValue = editorDynamic?.[key] ?? "";
    const normalizedValue = dynamicEditorValueFromModel(
      key === "explanationGeneratorTs" && !storedValue.trim()
        ? DEFAULT_EXPLANATION_GENERATOR_TS
        : storedValue,
    ).replace(/\r\n?/g, "\n");
    const value = key === "originParamsTs"
      ? originParamsEditorSource(normalizedValue)
      : normalizedValue;
    let section;
    let fieldStartLineNumber: number | undefined;
    try {
      const isolatedSource = QuizTsService.composeTemplateSource({
        paramsGeneratorTs:
          key === "paramsGeneratorTs" ? value : "() => {\n  return {}\n}",
        questionGeneratorTs:
          key === "questionGeneratorTs"
            ? value
            : "({}) => {\n  return {} as never\n}",
        explanationGeneratorTs:
          key === "explanationGeneratorTs"
            ? value
            : DEFAULT_EXPLANATION_GENERATOR_TS,
        originParamsTs: key === "originParamsTs" ? value : "{}",
      });
      const fieldOffset = isolatedSource.indexOf(value);
      if (fieldOffset >= 0)
        fieldStartLineNumber = isolatedSource.slice(0, fieldOffset).split("\n").length;
      section = QuizTsService.getTemplateEditorSections(isolatedSource).find(
        (item) => item.id === id,
      );
    } catch {
      /* An invalid field must not affect any other editor. */
    }
    const lineCount = Math.max(1, value.split("\n").length);
    const sectionEditableLineRange =
      section?.editableStartLineNumber != null &&
      section.editableEndLineNumber != null &&
      fieldStartLineNumber != null
        ? {
            startLineNumber:
              section.editableStartLineNumber - fieldStartLineNumber + 1,
            endLineNumber:
              section.editableEndLineNumber - fieldStartLineNumber + 1,
          }
        : undefined;
    const editableLineRange = id === "origin" && lineCount > 2
      ? { startLineNumber: 2, endLineNumber: lineCount - 1 }
      : sectionEditableLineRange;
    const editableCode = editableLineRange
      ? value
          .split("\n")
          .slice(
            editableLineRange.startLineNumber - 1,
            editableLineRange.endLineNumber,
          )
          .join("\n")
      : value;
    const sharedContext = quizSharedEditorContext(quizSharedCode);
    const paramsGeneratorTs = editorDynamic?.paramsGeneratorTs.trim();
    const modelEnvelope = dynamicEditorModelEnvelope(
      id === "question" || id === "explanation"
        ? paramsGeneratorTs
        : undefined,
      id === "question" || id === "explanation"
        ? originParamsValueFromEditor(editorDynamic?.originParamsTs ?? "").trim()
        : undefined,
    );
    const extraLib = sharedContext
      ? {
          content: sharedContext,
          filePath: editorModelUri(`${path}.shared-context.ts`),
          replaceGroup: "active-quiz-shared-context",
        }
      : undefined;
    const hasLeakedEditorEnvelope = storedValue.includes(
      'const QB = null as unknown as import("@tnp/getgo-logics/quiz-builder/QuizBuilder").QuizBuilder;',
    );
    const repairedValue = key === "originParamsTs"
      ? originParamsValueFromEditor(storedValue)
      : dynamicEditorValueFromModel(storedValue);
    return {
      id,
      key,
      value,
      lineCount,
      editableLineRange,
      editableCode,
      extraLib,
      modelContext: modelEnvelope.prefix,
      modelContextSuffix: modelEnvelope.suffix,
      hasLeakedEditorEnvelope,
      repairedValue,
      onBlur: id === "params" || id === "origin"
        ? () => {
            if (!editedSignatureSourcesRef.current.delete(id)) return;
            synchronizeDependentSignatures(`${id}-edited-blur`);
          }
        : undefined,
    };
  });
  const applyAiChanges = (next: ContestQuizQuestionRecord) => {
    if (signatureSyncTimerRef.current !== null) {
      window.clearTimeout(signatureSyncTimerRef.current);
      signatureSyncTimerRef.current = null;
    }
    editedSignatureSourcesRef.current.clear();
    const codeChanged = generatorSourceKey(latestRecordRef.current) !== generatorSourceKey(next);
    latestRecordRef.current = next;
    pendingDynamicChangeRef.current = true;
    if (codeChanged) setEditorRepairRevision(current => current + 1);
    onChange(next);
    void generate(true);
  };
  const aiGenerator = (
    <DynamicQuestionAi
      key={path}
      record={record}
      context={{ ...context, manifestPath }}
      locale={locale}
      diagnostics={errors.map((error) => error.summary)}
      hasGeneratedExplanation={Boolean(
        text(preview.question.explanation?.en).trim() ||
          text(preview.question.explanation?.vi).trim(),
      )}
      onApply={applyAiChanges}
      onHistoryOpen={() => setAiHistoryOpen(true)}
      onDraftJobChange={onAiDraftJobChange}
      promptless={aiPromptless}
      conversation={aiPromptless ? { open: aiConversationOpen, target: aiConversationTarget, exclusive: aiConversationExclusive,
        column: aiConversationExclusive ? { collapsed: aiColumnCollapsed, toggle: toggleAiColumn } : undefined,
        toggle: toggleAiConversation, discardDraft: onDiscardAiDraft, reviewActions: aiReviewActions } : undefined}
      leadingActions={aiLeadingActions}
      trailingActions={aiTrailingActions}
      route={aiRoute ?? ""}
    />
  );
  const codeEditors = editorFields.map((field) => (
    <ui.AccordionSection
      preferenceKey={`dynamic-question:${record.question_no}:${field.id}`}
      className="advanced-question-editor-panel"
      title={panelCopy[field.id].title}
      description={panelCopy[field.id].description}
      key={field.id}
      actionsAlwaysVisible={layout !== "comparison"}
      actions={layout !== "comparison" ? (
        <span className="button-group">
          <Button
            variant="icon"
            title={field.hasLeakedEditorEnvelope ? "Repair corrupted editor code" : "Reload editor from saved code"}
            aria-label={`Repair ${panelCopy[field.id].title} code`}
            icon={<RotateCcw size={16} />}
            onClick={() => {
                updateField(field.key, field.repairedValue);
                setEditorRepairRevision((current) => current + 1);
                toast.show({
                  title: "Editor code repaired",
                  description: `${panelCopy[field.id].title} was restored.`,
                  variant: "success",
                });
            }}
          />
          <Button
            variant="icon"
            title={copiedPanel === field.id ? "Copied" : "Copy editable code"}
            aria-label={copiedPanel === field.id ? "Editable code copied" : `Copy ${panelCopy[field.id].title} editable code`}
            icon={copiedPanel === field.id ? <Check size={16} /> : <Copy size={16} />}
            onClick={() => {
              void window.getgo.copyText(field.editableCode).then(() => {
                setCopiedPanel(field.id);
                window.setTimeout(
                  () => setCopiedPanel((current) => current === field.id ? null : current),
                  1400,
                );
              }).catch((cause: unknown) => {
                toast.show({
                  title: "Could not copy code",
                  description: cause instanceof Error ? cause.message : String(cause),
                  variant: "error",
                });
              });
            }}
          />
        </span>
      ) : undefined}
      expanded={expandedCodePanels.has(field.id)}
      onExpandedChange={(expanded) =>
        setExpandedCodePanels((current) => {
          const next = new Set(current);
          if (expanded) next.add(field.id);
          else next.delete(field.id);
          return next;
        })
      }
    >
      <div className="question-code-workspace">
        <QuizCodeEditor
          key={`${path}.${field.id}.${editorRepairRevision}.${codeRevision}`}
          value={field.value}
          path={`${path}.${field.id}.ts`}
          autoHeight
          minHeight={120}
          visibleLineRange={{
            startLineNumber: 1,
            endLineNumber: field.lineCount,
          }}
          editableLineRange={field.editableLineRange}
          extraLib={field.extraLib}
          modelContext={field.modelContext}
          modelContextSuffix={field.modelContextSuffix}
          relativeLineNumbers
          onChange={(value) => updateField(
            field.key,
            field.id === "origin"
              ? originParamsValueFromEditor(value)
              : value,
          )}
          onBlur={field.onBlur}
          onSave={onSave}
          onValidate={
            field.id === "question"
              ? (markers) =>
                  setErrors(
                    markers
                      .filter((marker) => marker.severity === 8)
                      .map((marker) => {
                        const location = `${marker.startLineNumber}:${marker.startColumn}`;
                        return {
                          summary: `TypeScript [TS${marker.code}] ${location} — ${marker.message}`,
                          detail: [
                            "Name: TypeScript diagnostic",
                            `Code: TS${marker.code}`,
                            `Location: ${location}`,
                            `Message: ${marker.message}`,
                          ].join("\n"),
                        };
                      }),
                  )
              : undefined
          }
        />
      </div>
    </ui.AccordionSection>
  ));
  return (
    <>
      <div
        className={`advanced-question-layout${layout === "comparison" ? " is-comparison-layout" : ""}${aiColumnCollapsed ? " is-ai-collapsed" : aiConversationOpen ? (aiConversationExclusive ? " is-ai-view" : " has-ai-conversation") : ""}`}
      >
        {aiConversationExclusive ? (
          <div className="advanced-question-workspace">
            {aiGenerator}
            {aiColumnCollapsed ? null : aiConversationOpen
              ? <div className="advanced-question-conversation" ref={setAiConversationTarget} />
              : <div className="advanced-question-editors">{codeEditors}</div>}
          </div>
        ) : (
          <div className="advanced-question-editors">
            {aiGenerator}
            {codeEditors}
          </div>
        )}
        {!aiConversationExclusive && aiConversationOpen && <div className="advanced-question-conversation" ref={setAiConversationTarget} />}
        <div className="advanced-question-sidebar">
          <Panel
            className="question-preview-panel"
            title={layout === "comparison"
              ? <span className="question-match-title">
                  <span>{compareCopy.dynamicPanel}</span>
                  <QuestionMatchIndicator
                    result={originalContentMatch}
                    copy={compareCopy}
                    onClick={originalContentMatch ? () => setComparisonOpen(true) : undefined}
                  />
                </span>
              : `Question ${preview.question.question_no}`}
            meta={
              <span className="question-preview-actions">
                {dynamicHeaderActions}
                {onFeedbackSave ? (
                  <QuestionFeedback
                    feedback={record.feedback}
                    onSave={onFeedbackSave}
                  />
                ) : null}
                <Button
                  ref={generateButton}
                  variant="icon"
                  className={hasDynamicParams ? "dynamic-preview-generate is-active" : undefined}
                  title={ui.withGenerateShortcut(compareCopy.generateQuestion)}
                  aria-label={compareCopy.generateQuestion}
                  icon={<Zap size={16} />}
                  onClick={() => void generate()}
                />
                <Button
                  variant="icon"
                  title="Generate original question"
                  aria-label="Generate original question"
                  icon={<History size={16} />}
                  onClick={() => void generate(true)}
                />
                {layout === "comparison" && <ui.ActionMenu iconButton label={compareCopy.moreActions} menuClassName="question-actions-menu">
                  <QuestionTestButton locale={locale} supportedLanguages={supportedLanguages} record={record} manifestPath={manifestPath}
                    question={preview.question}
                    onNewVersion={record.advancedDynamic ? async () =>
                      (await questionService.generateDynamic(latestRecordRef.current, false, quizSharedCode)).question : undefined} />
                  {onSavePanelNote && <QuestionPanelNote locale={locale} value={record.aiInstruction?.panelNotes?.dynamic}
                    onSave={note => onSavePanelNote("dynamic", note)} />}
                  {dynamicMenuActions}
                </ui.ActionMenu>}
              </span>
            }
          >
            {record.dynamicValidation?.status === "error" &&
              <ui.ErrorFrame message={record.dynamicValidation.diagnostics.join("\n")} />}
            {/* With a context chip, the chip and the preview share one scroll area, laid out as on the Static tab. */}
            {(() => {
              const shown = <Preview
                heading={layout === "comparison"
                  ? <QuestionHeading number={record.question_no} question={record} locale={locale} />
                  : undefined}
                question={preview.question}
                supportedLanguages={supportedLanguages}
                locale={locale}
                params={preview.params}
                generationPerformance={previewIsCurrent ? previewPerformance : undefined}
                manifestPath={manifestPath}
              />;
              return previewBadge
                ? <div className="quiz-review-panel-content question-preview-with-context">{previewBadge}{shown}</div>
                : shown;
            })()}
            {currentErrors.length > 0 && (
              <div className="question-editor-errors">
                <strong>Type or generation error</strong>
                {currentErrors.map((error, index) => (
                  <span key={index} className="question-editor-error">
                    <span>{error.summary}</span>
                    <details open>
                      <summary>Error details</summary>
                      <pre>{error.detail}</pre>
                    </details>
                  </span>
                ))}
              </div>
            )}
          </Panel>
        </div>
        {layout === "comparison" && (onSaveStatic
          ? <div className="advanced-question-static-sidebar">
              <QuizStaticReviewPanel record={record} preview={questionService.loadStatic(record)}
                manifestPath={manifestPath} supportedLanguages={supportedLanguages} locale={locale}
                hasSourcePdf={false} aiContext={context} aiRoute={(aiRoute ?? "").replace(/\/dynamic$/, "")}
                copy={compareCopy} reviewPending={staticReviewPending} reviewDisabled={staticReviewPending}
                onToggleReviewed={onToggleStaticReviewed}
                headingBadge={previewBadge}
                syncAction={staticSyncAction}
                actionsInMenu
                resetAction={onResetStatic && <ResetStaticQuestionAction locale={locale} disabled={staticReviewPending} onReset={onResetStatic} />}
                noteAction={onSavePanelNote && <QuestionPanelNote locale={locale}
                  value={record.aiInstruction?.panelNotes?.static} onSave={note => onSavePanelNote("static", note)} />}
                onSave={onSaveStatic} onReload={async () => onReloadStatic?.()} onLocateQuestion={() => undefined} />
            </div>
          : <div className="advanced-question-static-sidebar">
              <Panel className="question-preview-panel" title={compareCopy.staticPanel}>
                <QuestionReviewPreview question={staticQuestion} locale={locale}
                  manifestPath={manifestPath} supportedLanguages={supportedLanguages} />
              </Panel>
            </div>)}
      </div>
      {aiHistoryOpen && (record.aiResponse || record.aiFixHistory?.length) && (
        <AiHistoryDrawer
          record={record}
          onClose={() => setAiHistoryOpen(false)}
        />
      )}
      {comparisonOpen && originalContentMatch && <QuestionMatchDetailsDialog
        onFix={async difference => {
          let imagesMayVary = false;
          try {
            const original = await questionService.generateDynamic(record, true, quizSharedCode);
            const edited = structuredClone(original.question) as unknown as ContestQuizQuestionRecord;
            const path = difference.path === "images" ? ["image_datas"] : difference.path.split(".");
            let target = edited as unknown as Record<string, unknown>;
            let source = record as unknown as Record<string, unknown>;
            for (const key of path.slice(0, -1)) {
              target = target[key] as Record<string, unknown>;
              source = source[key] as Record<string, unknown>;
            }
            const key = path.at(-1)!;
            target[key] = structuredClone(source[key]);
            let candidate: ContestQuizQuestionRecord;
            if (difference.path === "explanation.images") {
              const images = (source[key] ?? []) as string[];
              if (images.length) {
                // The static picture shows the original numbers, so it only suits a question whose versions are all alike.
                const versions = [];
                for (let i = 0; i < 8; i++)
                  versions.push((await questionService.generateDynamic(record, false, quizSharedCode)).question);
                imagesMayVary = !dynamicContentIsFixed(original.question, versions);
                if (imagesMayVary) throw new Error();
              }
              candidate = await setDynamicExplanationImages(record, images);
            } else candidate = await applyDynamicInlineEdits(record, original, edited);
            const generated = await questionService.generateDynamic(candidate, true, quizSharedCode);
            const before = questionContentDifferences(original.question, staticQuestion, formatAuthoringChoice);
            const after = questionContentDifferences(generated.question, staticQuestion, formatAuthoringChoice);
            if (after.some(item => item.path === difference.path)
              || JSON.stringify(after) !== JSON.stringify(before.filter(item => item.path !== difference.path)))
              throw new Error();
            for (let i = 0; i < 3; i++) await questionService.generateDynamic(candidate, false, quizSharedCode);
            onChange(candidate);
            latestRecordRef.current = candidate;
            await generate(true);
          } catch {
            throw new Error(imagesMayVary ? compareCopy.comparisonFixImagesVary : compareCopy.comparisonFixFailed);
          }
        }}
        dynamicQuestion={preview.question}
        staticQuestion={staticQuestion}
        copy={compareCopy}
        onClose={() => setComparisonOpen(false)}
      />}
    </>
  );
}
