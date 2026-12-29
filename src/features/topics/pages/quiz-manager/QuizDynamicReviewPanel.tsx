import { QuestionHeading } from "../../../quiz-editor/components/QuestionHeading";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { History, Pencil, RefreshCcw, RefreshCw, Save, SlidersHorizontal, Sparkles, X, Zap } from "lucide-react";
import { QuestionDynamicHistoryButton } from "./QuestionDynamicHistoryButton";
import type { ContestQuizQuestionRecord } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import { DynamicQuestionAiProcessing } from "../../../quiz-editor/components/QuestionAiControls";
import { DynamicQuestionAi } from "../../../quiz-editor/components/DynamicQuestionAi";
import { formatAuthoringChoice, questionService, type GeneratedQuestion, type RuntimeQuestion } from "../../../quiz-editor/components/question-service";
import { questionContentMatchResult, type QuestionContentMatchResult } from "../../../quiz-editor/domain/question-comparison";
import { formatQuestionCode } from "../../../quiz-editor/domain/question-dynamics";
import { withQuestionStatus } from "../../../quiz-editor/domain/question-status";
import { applyDynamicInlineEdits } from "../../../quiz-editor/domain/dynamic-inline-edit";
import { QuestionMatchIndicator } from "../../../quiz-editor/components/QuestionMatchIndicator";
import { QuestionMatchDetailsDialog, type MatchDetailsCopy } from "../../../quiz-editor/components/QuestionMatchDetailsDialog";
import { QuizReviewToggle } from "./QuizReviewToggle";
import { QuestionTestButton } from "../../../quiz-editor/components/QuestionTestButton";
import { QuestionInlinePreviewEditor, type InlineQuestionEditorCopy } from "./QuestionInlinePreviewEditor";

type Copy = InlineQuestionEditorCopy & MatchDetailsCopy & {
  dynamicQuestion: string; editAction: string; quickEdit: string; advancedEdit: string;
  aiRegenerate: string; resetCodeAction: string; resetDynamicCodeConfirmation: string;
  reflectStaticQuestion: string; reflectStaticFailed: string;
  discardInlineEdit: string; saveInlineEdit: string; discardDynamicEdit: string;
  saveDynamicEdit: string; questionLabel: string; questionFailed: string;
  generateOriginal: string; generateQuestion: string; markDynamicReviewed: string;
  markDynamicPending: string; originalContentMatched: string;
  originalContentPartiallyMatched: string; originalContentDifferent: string;
  originalContentMatchedDescription: string; originalContentPartiallyMatchedDescription: string;
  originalContentDifferentDescription: string; englishLanguage: string; vietnameseLanguage: string;
  originalContentPresentationMatchedDescription: string;
  aiInstruction: string; aiInstructionDescription: string; aiInstructionPlaceholder: string;
  aiInstructionUseLatex: string; aiInstructionUseLatexDescription: string;
  aiInstructionSave: string; aiInstructionClear: string;
  aiInstructionIgnoreImage: string; aiInstructionIgnoreImageDescription: string;
  aiInstructionFixTranslation: string; aiInstructionFixTranslationDescription: string;
  cancelEdit: string;
};

export function QuizDynamicReviewPanel({ locale, record, generated, staticQuestion,
  matchResult, generationError, manifestPath, hasSourcePdf, supportedLanguages,
  copy, reviewPending, reviewDisabled, onToggleReviewed, onEdit, onSaveInline,
  onSaveDraft, onGenerateDraft, aiContext, aiRoute,
  onSaveAiInstruction,
}: {
  locale: "en" | "vi"; record: ContestQuizQuestionRecord; generated?: GeneratedQuestion;
  staticQuestion: RuntimeQuestion; matchResult: QuestionContentMatchResult | null;
  generationError?: string; manifestPath: string; hasSourcePdf: boolean;
  supportedLanguages: Array<"en" | "vi">; copy: Copy; reviewPending: boolean;
  reviewDisabled: boolean; onToggleReviewed(advanceToNextUnreviewed: boolean): void; onEdit(): void;
  onSaveInline(record: ContestQuizQuestionRecord, original: GeneratedQuestion): Promise<void>;
  onSaveDraft(record: ContestQuizQuestionRecord): Promise<void>;
  onSaveAiInstruction(record: ContestQuizQuestionRecord): Promise<void>;
  onGenerateDraft(record: ContestQuizQuestionRecord, mode: "original" | "dynamic"): Promise<GeneratedQuestion>;
  aiContext: Record<string, unknown>; aiRoute: string;
}) {
  const [inlineDraft, setInlineDraft] = useState<ContestQuizQuestionRecord | null>(null);
  const [codeDraft, setCodeDraft] = useState<ContestQuizQuestionRecord | null>(null);
  const [draftPreview, setDraftPreview] = useState<GeneratedQuestion | null>(null);
  const [draftPreviewMode, setDraftPreviewMode] = useState<"original" | "dynamic" | null>(null);
  const [draftJobId, setDraftJobId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyMode, setBusyMode] = useState<"ai" | "original" | "dynamic" | "reflect" | "reset" | null>(null);
  const [regenerateRequest, setRegenerateRequest] = useState(0);
  const [aiElapsed, setAiElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [instructionDraft, setInstructionDraft] = useState(record.aiInstruction?.text ?? "");
  const [instructionIgnoreImage, setInstructionIgnoreImage] = useState(Boolean(record.aiInstruction?.ignoreImage));
  const [instructionFixTranslation, setInstructionFixTranslation] = useState(Boolean(record.aiInstruction?.fixTranslation));
  const [instructionUseLatex, setInstructionUseLatex] = useState(Boolean(record.aiInstruction?.useLatex));
  const [instructionSaving, setInstructionSaving] = useState(false);
  useEffect(() => {
    setInlineDraft(null); setCodeDraft(null); setDraftPreview(null); setDraftPreviewMode(null); setDraftJobId(null); setError(null);
    setComparisonOpen(false); setBusyMode(null);
    setInstructionDraft(record.aiInstruction?.text ?? "");
    setInstructionIgnoreImage(Boolean(record.aiInstruction?.ignoreImage));
    setInstructionFixTranslation(Boolean(record.aiInstruction?.fixTranslation));
    setInstructionUseLatex(Boolean(record.aiInstruction?.useLatex));
  }, [record.question_no]);
  useEffect(() => {
    setInstructionDraft(record.aiInstruction?.text ?? "");
    setInstructionIgnoreImage(Boolean(record.aiInstruction?.ignoreImage));
    setInstructionFixTranslation(Boolean(record.aiInstruction?.fixTranslation));
    setInstructionUseLatex(Boolean(record.aiInstruction?.useLatex));
  }, [record.aiInstruction?.text, record.aiInstruction?.ignoreImage, record.aiInstruction?.fixTranslation, record.aiInstruction?.useLatex]);
  useEffect(() => {
    if (busyMode !== "ai") { setAiElapsed(0); return; }
    const startedAt = Date.now();
    const timer = window.setInterval(() => setAiElapsed(Math.floor((Date.now() - startedAt) / 1000)), 250);
    return () => window.clearInterval(timer);
  }, [busyMode]);

  const previewDraft = useCallback(async (draft: ContestQuizQuestionRecord, mode: "original" | "dynamic") => {
    setBusyMode(mode); setError(null);
    try { setDraftPreview(await onGenerateDraft(draft, mode)); setDraftPreviewMode(mode); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusyMode(null); }
  }, [onGenerateDraft]);
  const applyCodeDraft = useCallback((draft: ContestQuizQuestionRecord) => {
    setCodeDraft(draft); setDraftPreview(null); setDraftPreviewMode(null); setError(null);
    void previewDraft(draft, "original");
  }, [previewDraft]);
  const beginInlineEdit = () => {
    if (!generated) return;
    setInlineDraft({ ...record, ...generated.question, advancedDynamic: record.advancedDynamic } as ContestQuizQuestionRecord);
    setError(null);
  };
  const inlineDirty = Boolean(inlineDraft && generated && JSON.stringify({
    text_en: inlineDraft.text_en, text_vn: inlineDraft.text_vn, image_datas: inlineDraft.image_datas,
    answer: inlineDraft.answer, explanation: inlineDraft.explanation,
  }) !== JSON.stringify({
    text_en: generated.question.text_en, text_vn: generated.question.text_vn,
    image_datas: generated.question.image_datas, answer: generated.question.answer,
    explanation: generated.question.explanation,
  }));
  const saveInline = async () => {
    if (!inlineDraft || !generated || !inlineDirty || saving) return;
    setSaving(true); setError(null);
    try { await onSaveInline(inlineDraft, generated); setInlineDraft(null); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setSaving(false); }
  };
  const saveCodeDraft = useCallback(async () => {
    if (!codeDraft || saving) return;
    setSaving(true); setError(null);
    try {
      await onSaveDraft(codeDraft);
      if (draftJobId) await window.getgo.resolveDynamicQuestionAiJobDraft(draftJobId, "saved");
      setCodeDraft(null); setDraftPreview(null); setDraftPreviewMode(null); setDraftJobId(null);
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setSaving(false); }
  }, [codeDraft, draftJobId, onSaveDraft, saving]);
  const discardCodeDraft = async () => {
    try {
      if (draftJobId) await window.getgo.resolveDynamicQuestionAiJobDraft(draftJobId, "discarded");
      setCodeDraft(null); setDraftPreview(null); setDraftPreviewMode(null); setDraftJobId(null); setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  ui.useSaveShortcut({ enabled: Boolean((inlineDraft && inlineDirty) || (codeDraft && draftPreview)) && !saving, onSave: () => void (inlineDraft ? saveInline() : saveCodeDraft()) });

  const reset = async () => {
    if (!window.confirm(copy.resetDynamicCodeConfirmation)) return;
    setBusyMode("reset"); setError(null);
    try {
      const { advancedDynamic: _advancedDynamic, ...staticRecord } = record;
      const resetDraft = questionService.createDynamicDraft(staticRecord as ContestQuizQuestionRecord);
      applyCodeDraft(await formatQuestionCode(withQuestionStatus({
        ...resetDraft,
        reviewStages: { static: Boolean(resetDraft.reviewStages?.static), dynamic: false },
      }, "pending")) as ContestQuizQuestionRecord);
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); setBusyMode(null); }
  };
  const reflectStatic = async () => {
    if (!record.advancedDynamic || !generated) return;
    setBusyMode("reflect"); setError(null);
    try {
      const staticExplanation = staticQuestion.explanation && typeof staticQuestion.explanation === "object"
        ? staticQuestion.explanation as Record<string, unknown>
        : {};
      const originalExplanation = generated.question.explanation && typeof generated.question.explanation === "object"
        ? generated.question.explanation as Record<string, unknown>
        : {};
      const reflected = await applyDynamicInlineEdits(record, generated, {
        ...record,
        ...staticQuestion,
        text_en: staticQuestion.text_en || generated.question.text_en,
        text_vn: staticQuestion.text_vn || generated.question.text_vn,
        explanation: {
          ...originalExplanation,
          ...(staticExplanation.en ? { en: staticExplanation.en } : {}),
          ...(staticExplanation.vi ? { vi: staticExplanation.vi } : {}),
        },
      } as ContestQuizQuestionRecord);
      const candidate = withQuestionStatus({
        ...reflected,
        reviewStages: { static: Boolean(record.reviewStages?.static), dynamic: false },
      }, "pending") as ContestQuizQuestionRecord;
      const preview = await onGenerateDraft(candidate, "original");
      const reflectedMatch = questionContentMatchResult(preview.question, staticQuestion, formatAuthoringChoice);
      if (!reflectedMatch.english || !reflectedMatch.vietnamese)
        throw new Error("The reflected dynamic question could not reproduce the static question. Nothing was applied.");
      setCodeDraft(candidate); setDraftPreview(preview); setDraftPreviewMode("original"); setDraftJobId(null);
    } catch (cause) {
      setError(`${copy.reflectStaticFailed}: ${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      setBusyMode(null);
    }
  };
  const displayed = draftPreview ?? generated;
  const validation = !codeDraft && record.dynamicValidation?.status === "error" ? record.dynamicValidation : undefined;
  const displayedMatch = draftPreview && draftPreviewMode === "original"
    ? questionContentMatchResult(draftPreview.question, staticQuestion, formatAuthoringChoice)
    : draftPreview ? null : matchResult;
  const anyBusy = Boolean(busyMode) || saving;
  const generateButton = ui.useGenerateShortcut();
  const savedInstruction = record.aiInstruction?.text?.trim() ?? "";
  const savedIgnoreImage = Boolean(record.aiInstruction?.ignoreImage);
  const savedFixTranslation = Boolean(record.aiInstruction?.fixTranslation);
  const savedUseLatex = Boolean(record.aiInstruction?.useLatex);
  const hasDraftInstruction = Boolean(instructionDraft.trim() || instructionIgnoreImage || instructionFixTranslation || instructionUseLatex);
  const hasAiInstruction = Boolean(record.aiInstruction);
  const instructionChanged = instructionDraft.trim() !== savedInstruction
    || instructionIgnoreImage !== savedIgnoreImage
    || instructionFixTranslation !== savedFixTranslation
    || instructionUseLatex !== savedUseLatex;
  return <section className="quiz-review-panel">
    <DynamicQuestionAi headless regenerateRequest={regenerateRequest}
      onBusyChange={(busy) => setBusyMode((current) => busy ? "ai" : current === "ai" ? null : current)}
      onDraftJobChange={setDraftJobId}
      record={record} context={aiContext} locale={locale}
       diagnostics={[]} onApply={applyCodeDraft}
      onHistoryOpen={() => undefined} route={aiRoute} />
    <header>
      <h2 className="question-match-title"><span>{copy.dynamicQuestion}</span>
        <QuestionMatchIndicator result={displayedMatch} copy={copy}
          onClick={displayed && displayedMatch ? () => setComparisonOpen(true) : undefined} />
      </h2>
      <span className="question-preview-actions">
        <QuestionDynamicHistoryButton record={record} locale={locale} />
        <QuestionTestButton locale={locale} supportedLanguages={supportedLanguages} record={record} manifestPath={manifestPath} disabled={anyBusy}
          question={inlineDraft ? inlineDraft as unknown as RuntimeQuestion : displayed?.question}
          onNewVersion={inlineDraft ? undefined : async () => (await onGenerateDraft(codeDraft ?? record, "dynamic")).question} />
        {inlineDraft && <InlineInsertHeaderAction locale={locale} />}
        <ui.Popover label={copy.aiInstruction} className="question-ai-instruction-popover" width={390}
          trigger={(props) => <ui.Button {...props} type="button" variant="icon" color={hasAiInstruction ? "primary" : "neutral"}
            className={`question-ai-instruction-button${hasAiInstruction ? " is-active" : ""}`}
            icon={<Sparkles size={16} />} title={copy.aiInstruction} aria-label={copy.aiInstruction}
            loading={instructionSaving} disabled={instructionSaving} />}
        >{({ close }) => {
          const saveInstruction = async (event: FormEvent) => {
            event.preventDefault();
            const text = instructionDraft.trim();
            if (!hasDraftInstruction || !instructionChanged || instructionSaving) return;
            setInstructionSaving(true);
            try {
              await onSaveAiInstruction({
                ...record,
                aiInstruction: {
                  ...(text ? { text } : {}),
                  ...(instructionIgnoreImage ? { ignoreImage: true } : {}),
                  ...(instructionFixTranslation ? { fixTranslation: "static-first" as const } : {}),
                  ...(instructionUseLatex ? { useLatex: true } : {}),
                  updatedAt: new Date().toISOString(),
                },
              });
              close();
            } catch {
              // The save owner reports the localized error toast.
            } finally {
              setInstructionSaving(false);
            }
          };
          const clearInstruction = async () => {
            if (!hasAiInstruction || instructionSaving) return;
            setInstructionSaving(true);
            try {
              const { aiInstruction: _aiInstruction, ...withoutInstruction } = record;
              await onSaveAiInstruction(withoutInstruction as ContestQuizQuestionRecord);
              setInstructionDraft("");
              setInstructionIgnoreImage(false);
              setInstructionFixTranslation(false);
              setInstructionUseLatex(false);
              close();
            } catch {
              // The save owner reports the localized error toast.
            } finally {
              setInstructionSaving(false);
            }
          };
          return <form className="question-ai-instruction-content" onSubmit={(event) => void saveInstruction(event)}>
            <ui.Form fields={[{
              name: "instruction", type: "textarea", label: copy.aiInstruction,
              placeholder: copy.aiInstructionPlaceholder, autoCompact: true, maxLines: 7,
            }, {
              name: "ignoreImage", type: "toggle", presentation: "row",
              label: copy.aiInstructionIgnoreImage, helper: copy.aiInstructionIgnoreImageDescription,
            }, {
              name: "fixTranslation", type: "toggle", presentation: "row",
              label: copy.aiInstructionFixTranslation, helper: copy.aiInstructionFixTranslationDescription,
            }, {
              name: "useLatex", type: "toggle", presentation: "row",
              label: copy.aiInstructionUseLatex, helper: copy.aiInstructionUseLatexDescription,
            }]} values={{ instruction: instructionDraft, ignoreImage: instructionIgnoreImage, fixTranslation: instructionFixTranslation, useLatex: instructionUseLatex }} autoFocus
              onChange={(name, value) => {
                if (name === "ignoreImage") setInstructionIgnoreImage(Boolean(value));
                else if (name === "fixTranslation") setInstructionFixTranslation(Boolean(value));
                else if (name === "useLatex") setInstructionUseLatex(Boolean(value));
                else setInstructionDraft(String(value ?? ""));
              }} />
            <small>{copy.aiInstructionDescription}</small>
            <div className="question-ai-instruction-actions">
              {hasAiInstruction && <ui.Button type="button" variant="outline" color="danger" disabled={instructionSaving} onClick={() => void clearInstruction()}>{copy.aiInstructionClear}</ui.Button>}
              <span />
              <ui.Button type="button" variant="outline" color="neutral" disabled={instructionSaving} onClick={() => { setInstructionDraft(savedInstruction); setInstructionIgnoreImage(savedIgnoreImage); setInstructionFixTranslation(savedFixTranslation); setInstructionUseLatex(savedUseLatex); close(true); }}>{copy.cancelEdit}</ui.Button>
              <ui.Button type="submit" variant="solid" color="primary" loading={instructionSaving} disabled={!hasDraftInstruction || !instructionChanged}>{copy.aiInstructionSave}</ui.Button>
            </div>
          </form>;
        }}</ui.Popover>
        {inlineDraft ? <>
          <ui.Button variant="icon" title={copy.discardInlineEdit} aria-label={copy.discardInlineEdit} icon={<X size={16} />} disabled={saving} onClick={() => { setInlineDraft(null); setError(null); }} />
          <ui.Button variant="icon" color="primary" title={copy.saveInlineEdit} aria-label={copy.saveInlineEdit} icon={<Save size={16} />} loading={saving} disabled={!inlineDirty} onClick={() => void saveInline()} />
        </> : codeDraft ? <>
          <ui.Button variant="icon" title={copy.generateOriginal} aria-label={copy.generateOriginal} icon={<History size={16} />} loading={busyMode === "original"} disabled={anyBusy} onClick={() => void previewDraft(codeDraft, "original")} />
          <ui.Button ref={generateButton} variant="icon" title={ui.withGenerateShortcut(copy.generateQuestion)} aria-label={copy.generateQuestion} icon={<Zap size={16} />} loading={busyMode === "dynamic"} disabled={anyBusy} onClick={() => void previewDraft(codeDraft, "dynamic")} />
          <ui.Button variant="icon" title={copy.discardDynamicEdit} aria-label={copy.discardDynamicEdit} icon={<X size={16} />} disabled={anyBusy} onClick={() => void discardCodeDraft()} />
          <ui.Button variant="icon" color="primary" title={copy.saveDynamicEdit} aria-label={copy.saveDynamicEdit} icon={<Save size={16} />} loading={saving} disabled={anyBusy || !draftPreview} onClick={() => void saveCodeDraft()} />
        </> : <>
          <QuizReviewToggle reviewed={Boolean(record.reviewStages?.dynamic)} pending={reviewPending} disabled={reviewDisabled} reviewedLabel={copy.markDynamicReviewed} pendingLabel={copy.markDynamicPending} onToggle={onToggleReviewed} />
          <ui.Button variant="icon" title={copy.generateOriginal} aria-label={copy.generateOriginal} icon={<History size={16} />} loading={busyMode === "original"} disabled={anyBusy} onClick={() => void previewDraft(record, "original")} />
          <ui.Button ref={generateButton} variant="icon" title={ui.withGenerateShortcut(copy.generateQuestion)} aria-label={copy.generateQuestion} icon={<Zap size={16} />} loading={busyMode === "dynamic"} disabled={anyBusy} onClick={() => void previewDraft(record, "dynamic")} />
          <ui.ActionMenu compact label={copy.editAction} triggerIcon={<Pencil size={16} />} disabled={anyBusy} items={[
            { id: "quick", label: copy.quickEdit, icon: Pencil, disabled: !generated, onSelect: beginInlineEdit },
            { id: "advanced", label: copy.advancedEdit, icon: SlidersHorizontal, onSelect: onEdit },
            { id: "ai", label: copy.aiRegenerate, icon: Sparkles, onSelect: () => setRegenerateRequest((value) => value + 1) },
            { id: "reflect", label: copy.reflectStaticQuestion, icon: RefreshCw, disabled: !record.advancedDynamic || !generated || Boolean(matchResult?.english && matchResult?.vietnamese), onSelect: () => void reflectStatic() },
            { id: "separator", type: "separator" },
            { id: "reset", label: copy.resetCodeAction, icon: RefreshCcw, onSelect: () => void reset() },
          ]} />
        </>}
      </span>
    </header>
    <div className={`quiz-review-panel-content${busyMode === "ai" && !codeDraft ? " is-ai-loading" : ""}`}>
      {error && <ui.ErrorFrame message={error} />}
      {validation && <ui.ErrorFrame message={validation.diagnostics.join("\n")} />}
      {inlineDraft ? <QuestionInlinePreviewEditor draft={inlineDraft} setDraft={setInlineDraft} manifestPath={manifestPath} hasSourcePdf={hasSourcePdf} supportedLanguages={supportedLanguages} locale={locale} copy={copy} preserveDynamicLogic />
        : busyMode === "ai" && !codeDraft ? <div className="quiz-review-ai-processing"><DynamicQuestionAiProcessing label="Regenerating question code…" elapsed={aiElapsed} /></div>
        : codeDraft && !draftPreview && busyMode ? <ui.PageLoading label={busyMode === "dynamic" ? copy.generateQuestion : copy.generateOriginal} />
        : error && !displayed ? null
        : (generationError && !codeDraft) || !displayed ? validation ? null : <ui.ErrorFrame message={`${copy.questionFailed} ${generationError ?? ""}`.trim()} />
        : <ui.QuestionReviewPreview heading={<QuestionHeading number={record.question_no} question={record} locale={locale} />} question={displayed.question} params={displayed.params} manifestPath={manifestPath} supportedLanguages={supportedLanguages} locale={locale} />}
    </div>
    {comparisonOpen && displayed && <QuestionMatchDetailsDialog dynamicQuestion={displayed.question} staticQuestion={staticQuestion} copy={copy} onClose={() => setComparisonOpen(false)} />}
  </section>;
}
import { InlineInsertHeaderAction } from "../../../../shared/ui/InlineInsertHeaderAction";
