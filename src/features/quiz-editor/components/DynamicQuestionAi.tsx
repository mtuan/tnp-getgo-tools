import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Check, History, RefreshCcw, Sparkles, Wrench, X } from "lucide-react";
import {
  QuizTsService,
  createDynamicQuestionBuildService,
} from "@tnp/getgo-logics/authoring";
import {
  QuizBuilder,
  QuizValueSerializer,
} from "@tnp/getgo-logics/quiz-builder";
import type {
  AppSettings,
  ContestQuizQuestionRecord,
  DynamicQuestionAiJob,
  DynamicQuestionFixResult,
  DynamicQuestionProposalResult,
} from "../../../shared/domain/models";
import { withQuestionStatus } from "../../../features/quiz-editor/domain/question-status";
import {
  formatDynamicCodeExpression,
  formatQuestionCode,
} from "../../../features/quiz-editor/domain/question-dynamics";
import { generationErrorDetail } from "../../../features/quiz-editor/domain/generation-error";
import {
  clearLastAiAttempt,
  lastAiAttemptStorageKey,
  loadLastAiAttempt,
  saveLastAiAttempt,
  type AiRequestSnapshot,
  type LastAiAttemptError,
} from "../../../features/quiz-editor/domain/last-ai-attempt";
import type { RuntimeQuestion } from "../../../shared/ui/QuestionPreview";
import { useToast } from "../../../shared/ui/Toast";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import {
  requiresDynamicFixInstructions,
  shouldRegenerateDynamicQuestion,
} from "../domain/dynamic-ai-intent";
import { PromptlessDynamicAiAction } from "./PromptlessDynamicAiAction";
const sourceKeys = [
  "paramsGeneratorTs", "questionGeneratorTs", "explanationGeneratorTs", "originParamsTs",
] as const;
const sha256 = async (source: string) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(source)),
    ),
  )
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
const builder = createDynamicQuestionBuildService({
  createBuilder: () => new QuizBuilder(),
  serialize: (value) => QuizValueSerializer.serialize(value),
  deserialize: (value) => QuizValueSerializer.deserialize(value),
  hash: sha256,
});
const elapsedLabel = (seconds: number) =>
  `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
export function DynamicQuestionAiProcessing({
  label,
  elapsed,
  onCancel,
}: {
  label: string;
  elapsed: number;
  onCancel?(): void;
}) {
  return <div className="ai-generator-processing">
    <span className="mini-spinner" />
    <strong>{label}</strong>
    <time>{elapsedLabel(elapsed)}</time>
    {onCancel && <ui.Button color="danger" onClick={onCancel}>Cancel</ui.Button>}
  </div>;
}
const hasExplanationContent = (value: unknown): boolean => {
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.some(hasExplanationContent);
  if (value && typeof value === "object")
    return Object.values(value).some(hasExplanationContent);
  return false;
};
const protectedQuestionFields = [
  "question_no",
  "category",
  "text_en",
  "text_vn",
  "image_datas",
  "answer",
] as const;
const protectedQuestionContent = (question: Record<string, unknown>) =>
  Object.fromEntries(
    protectedQuestionFields
      .filter((key) => question[key] !== undefined)
      .map((key) => [key, question[key]]),
  );
const comparableProtectedValue = (
  key: (typeof protectedQuestionFields)[number],
  value: unknown,
) => {
  if (
    key === "text_vn" &&
    (value === undefined || value === null || value === "")
  )
    return undefined;
  if (
    key === "image_datas" &&
    (value === undefined || (Array.isArray(value) && value.length === 0))
  )
    return undefined;
  return value;
};
const changedProtectedFields = (
  original: Record<string, unknown>,
  generated: Record<string, unknown>,
) =>
  protectedQuestionFields.filter(
    (key) =>
      JSON.stringify(comparableProtectedValue(key, original[key])) !==
      JSON.stringify(comparableProtectedValue(key, generated[key])),
  );
const displayProtectedValue = (value: unknown) =>
  value === undefined ? "—" : JSON.stringify(value, null, 2);
class ProtectedQuestionConflict extends Error {}
class AiSourceSyntaxError extends Error {
  constructor(message: string, readonly detail: string) {
    super(message);
    this.name = "AiSourceSyntaxError";
  }
}
const sourceFieldLabel = (key: (typeof sourceKeys)[number]) => ({
  paramsGeneratorTs: "parameters generator",
  questionGeneratorTs: "question generator",
  explanationGeneratorTs: "explanation generator",
  originParamsTs: "original parameters",
})[key];
const numberedSource = (source: string) => source
  .split("\n")
  .map((line, index) => `${String(index + 1).padStart(3, " ")} | ${line}`)
  .join("\n");
const proposalSummary = (
  proposal: Partial<DynamicQuestionProposalResult["proposal"]>,
) => ({
  parameterizedValues: Array.isArray(proposal.parameterizedValues)
    ? proposal.parameterizedValues
    : [],
  explanation:
    typeof proposal.explanation === "string"
      ? proposal.explanation
      : "Existing generated question code.",
  assumptions: Array.isArray(proposal.assumptions) ? proposal.assumptions : [],
  warnings: Array.isArray(proposal.warnings) ? proposal.warnings : [],
  confidence: typeof proposal.confidence === "number" ? proposal.confidence : 1,
});
export function DynamicQuestionAi({
  record,
  context,
  locale,
  manifestPath,
  supportedLanguages,
  diagnostics,
  hasGeneratedExplanation = false,
  onApply,
  onHistoryOpen,
  withinForm = false,
  promptless = false,
  leadingActions,
  trailingActions,
  route,
  headless = false,
  regenerateRequest = 0,
  onBusyChange,
  onDraftJobChange,
}: {
  record: ContestQuizQuestionRecord;
  context: Record<string, unknown>;
  locale: AppSettings["locale"];
  manifestPath: string;
  supportedLanguages: Array<"en" | "vi">;
  diagnostics: string[];
  hasGeneratedExplanation?: boolean;
  onApply(record: ContestQuizQuestionRecord): void;
  onHistoryOpen(): void;
  withinForm?: boolean;
  promptless?: boolean;
  leadingActions?: ReactNode;
  trailingActions?: ReactNode;
  route: string;
  headless?: boolean;
  regenerateRequest?: number;
  onBusyChange?(busy: boolean): void;
  onDraftJobChange?(jobId: string): void;
}) {
  const toast = useToast();
  const previewCopy = (locale === "vi" ? vi : en).aiFixPreview;
  const editorCopy = (locale === "vi" ? vi : en).quizCompare;
  const mode =
    record.aiResponse ||
    (Array.isArray(record.aiFixHistory) && record.aiFixHistory.length > 0) ||
    hasExplanationContent(record.explanation) ||
    hasGeneratedExplanation
      ? "fix"
      : "generate";
  const [instructions, setInstructions] = useState("");
  const [busy, setBusy] = useState(false);
  const [commandHeld, setCommandHeld] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const attemptStorageKey = lastAiAttemptStorageKey(context, record.question_no);
  const [lastAttemptError, setLastAttemptError] = useState<LastAiAttemptError | null>(
    () => loadLastAiAttempt(attemptStorageKey),
  );
  const [lastAttemptErrorOpen, setLastAttemptErrorOpen] = useState(false);
  const [rejectedFix, setRejectedFix] = useState<{
    question: RuntimeQuestion;
    changedFields: string[];
    original: Record<string, unknown>;
    generated: Record<string, unknown>;
    candidate: ContestQuizQuestionRecord;
  } | null>(null);
  const regenerationIntent = shouldRegenerateDynamicQuestion(
    mode,
    instructions,
    commandHeld,
  );
  const instructionsRef = useRef<HTMLTextAreaElement>(null);
  const requestVersion = useRef(0);
  const requestInFlight = useRef(false);
  const activeJobId = useRef<string | null>(null);
  const handledJobIds = useRef(new Set<string>());
  const handledRegenerateRequest = useRef(regenerateRequest);
  useEffect(
    () => () => {
      requestVersion.current += 1;
    },
    [],
  );
  useEffect(() => {
    setLastAttemptError(loadLastAiAttempt(attemptStorageKey));
    setLastAttemptErrorOpen(false);
  }, [attemptStorageKey]);
  useEffect(() => {
    const url = new URL(route, "app://getgo");
    const requestedJobId = url.searchParams.get("aiJob");
    const version = ++requestVersion.current;
    void (async () => {
      const jobs = (await window.getgo.getDynamicQuestionAiJobs()).jobs;
      const jobId = requestedJobId
        ?? jobs.find((job) => ["queued", "running"].includes(job.status) && job.input.route === url.pathname)?.id
        ?? jobs.find((job) => job.status === "completed" && job.draftStatus === "pending" && job.input.route === url.pathname)?.id;
      if (!jobId || handledJobIds.current.has(jobId)) return;
      handledJobIds.current.add(jobId);
      activeJobId.current = jobId;
      requestInFlight.current = true;
      setBusy(true);
      return waitForJob(jobId);
    })().then(async (job) => {
      if (!job) return;
      if (version !== requestVersion.current) return;
      if (job.input.route !== url.pathname)
        throw new Error("This AI result belongs to another question.");
      if (job.status !== "completed" || !job.result)
        throw new Error(job.error ?? "The AI job did not produce a result.");
      const startedAt = Date.parse(job.startedAt ?? job.createdAt);
      if (job.operation === "fix")
        await applyFixed(job.result as DynamicQuestionFixResult, startedAt, version);
      else
        await applyGenerated(
          job.result as DynamicQuestionProposalResult,
          startedAt,
          version,
          job.operation === "regenerate",
        );
      onDraftJobChange?.(job.id);
      toast.show({
        title: job.operation === "fix" ? editorCopy.aiFixLoaded : editorCopy.aiProposalLoaded,
        description: editorCopy.aiDraftResultDescription,
      });
    }).catch((cause) => {
      if (version !== requestVersion.current) return;
      toast.show({
        title: editorCopy.aiResultLoadFailed,
        description: cause instanceof Error ? cause.message : String(cause),
        variant: "error",
      });
    }).finally(() => {
      if (version !== requestVersion.current) return;
      activeJobId.current = null;
      requestInFlight.current = false;
      setBusy(false);
    });
  }, [route]);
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
  useEffect(() => {
    if (!busy) {
      setElapsed(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(
      () => setElapsed(Math.floor((Date.now() - startedAt) / 1000)),
      250,
    );
    return () => window.clearInterval(timer);
  }, [busy]);
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  useEffect(() => {
    if (!regenerateRequest || regenerateRequest === handledRegenerateRequest.current)
      return;
    handledRegenerateRequest.current = regenerateRequest;
    void submit(undefined, true);
  }, [regenerateRequest]);
  useEffect(() => {
    const input = instructionsRef.current;
    if (!input) return;
    input.style.height = "auto";
    const contentHeight = input.scrollHeight;
    input.style.height = `${Math.min(contentHeight, 76)}px`;
    input.style.overflowY = contentHeight > 76 ? "auto" : "hidden";
  }, [instructions]);
  async function formatSource(
    key: (typeof sourceKeys)[number],
    source: string,
  ) {
    try {
      const formatted = key === "originParamsTs"
        ? (await QuizTsService.formatSnippet(`(${source})`))
            .trim()
            .replace(/^;\s*/, "")
        : await formatDynamicCodeExpression(source);
      return key === "originParamsTs"
        ? formatted.replace(/^\(\s*/, "").replace(/\s*\)$/, "")
        : formatted;
    } catch (cause) {
      const parserMessage = cause instanceof Error ? cause.message : String(cause);
      const message = editorCopy.aiInvalidSource
        .replace("{field}", sourceFieldLabel(key))
        .replace("{message}", parserMessage);
      throw new AiSourceSyntaxError(
        message,
        `${message}\n\n${numberedSource(source.trim())}`,
      );
    }
  }
  async function applyGenerated(
    result: DynamicQuestionProposalResult,
    startedAt: number,
    version: number,
    resetFixHistory = false,
  ) {
    const fields = Object.fromEntries(
      await Promise.all(
        sourceKeys.map(async (key) => [
          key,
          await formatSource(key, String(result.proposal[key] ?? "")),
        ]),
      ),
    );
    if (version !== requestVersion.current) return;
    const generatedDynamic = fields as NonNullable<
      ContestQuizQuestionRecord["advancedDynamic"]
    >;
    const candidate = withQuestionStatus(
      {
        ...record,
        authoringMode: "advanced-dynamic",
        advancedDynamic: generatedDynamic,
        aiResponse: {
          ...result,
          generatedAt: new Date().toISOString(),
          processingTimeMs: Date.now() - startedAt,
        },
        ...(resetFixHistory ? { aiFixHistory: [] } : {}),
      },
      "pending",
    );
    if (!resetFixHistory) {
      const originResult = await builder.generateOriginal(
        QuizTsService.composeTemplateSource(generatedDynamic),
      );
      if (!originResult)
        throw new Error(
          "AI generation could not reproduce the static question from its origin parameters.",
        );
      const originalContent = protectedQuestionContent(record);
      const generatedContent = protectedQuestionContent(
        originResult.question as unknown as Record<string, unknown>,
      );
      const contentChanges = changedProtectedFields(
        originalContent,
        generatedContent,
      );
      if (contentChanges.length) {
        setRejectedFix({
          question: originResult.question as RuntimeQuestion,
          changedFields: contentChanges,
          original: originalContent,
          generated: generatedContent,
          candidate,
        });
        throw new ProtectedQuestionConflict(
          `AI generation changed protected question content (${contentChanges.join(", ")}). Nothing was applied.`,
        );
      }
    }
    if (version !== requestVersion.current) return;
    onApply(await formatQuestionCode(candidate) as ContestQuizQuestionRecord);
  }
  async function applyFixed(
    result: DynamicQuestionFixResult,
    startedAt: number,
    version: number,
  ) {
    const history = Array.isArray(record.aiFixHistory) ? record.aiFixHistory : [];
    const currentProposal = history.at(-1)?.proposal ?? record.aiResponse?.proposal ?? {
      ...record.advancedDynamic!,
      parameterizedValues: [], explanation: "Existing generated question code.",
      assumptions: [], warnings: [], confidence: 1,
    };
    const changed = Object.fromEntries(await Promise.all(result.changes.map(async (change) => [
      change.field,
      await formatSource(change.field, change.source),
    ])));
    if (version !== requestVersion.current) return;
    const advancedDynamic = { ...record.advancedDynamic!, ...changed };
    const proposal = { ...currentProposal, ...advancedDynamic, ...result.summary };
    const candidate = withQuestionStatus({
      ...record,
      advancedDynamic,
      aiFixHistory: [...history, {
        ...result, proposal, generatedAt: new Date().toISOString(),
        processingTimeMs: Date.now() - startedAt,
      }],
    }, "pending");
    const originResult = await builder.generateOriginal(QuizTsService.composeTemplateSource(advancedDynamic));
    if (!originResult) throw new Error("AI fix could not reproduce the original question from its origin parameters.");
    const originalContent = protectedQuestionContent(record);
    const generatedContent = protectedQuestionContent(originResult.question as unknown as Record<string, unknown>);
    const contentChanges = changedProtectedFields(originalContent, generatedContent);
    if (contentChanges.length) {
      setRejectedFix({
        question: originResult.question as RuntimeQuestion,
        changedFields: contentChanges, original: originalContent,
        generated: generatedContent, candidate,
      });
      throw new ProtectedQuestionConflict(
        `AI fix changed protected question content (${contentChanges.join(", ")}). Nothing was applied.`,
      );
    }
    onApply(await formatQuestionCode(candidate) as ContestQuizQuestionRecord);
  }

  async function waitForJob(jobId: string): Promise<DynamicQuestionAiJob> {
    for (;;) {
      const job = await window.getgo.getDynamicQuestionAiJob(jobId);
      if (!job) throw new Error("The AI job could not be found.");
      if (!["queued", "running", "paused"].includes(job.status)) return job;
      await new Promise((resolve) => window.setTimeout(resolve, 750));
    }
  }
  async function submit(
    event?: FormEvent,
    forceRegenerate = false,
    instructionOverride?: string,
  ) {
    event?.preventDefault();
    if (requestInFlight.current) return;
    const requestInstructions = instructionOverride === undefined
      ? instructions.trim()
      : instructionOverride;
    const regenerate = instructionOverride === undefined
      ? forceRegenerate || regenerationIntent
      : forceRegenerate;
    if (requiresDynamicFixInstructions(mode, requestInstructions, regenerate)) {
      toast.show({
        title: "Fix instructions required",
        description: "Describe what the AI should repair.",
        variant: "error",
      });
      return;
    }
    const version = ++requestVersion.current;
    requestInFlight.current = true;
    const startedAt = Date.now();
    const operation: AiRequestSnapshot["operation"] = regenerate
      ? "regenerate"
      : mode;
    let failureDynamic = record.advancedDynamic;
    setRejectedFix(null);
    setCommandHeld(regenerate);
    setBusy(true);
    try {
      const currentProposal = Array.isArray(record.aiFixHistory)
        ? record.aiFixHistory.at(-1)?.proposal ?? record.aiResponse?.proposal
        : record.aiResponse?.proposal;
      const currentSummary = proposalSummary(currentProposal ?? {
        ...record.advancedDynamic!, parameterizedValues: [],
        explanation: "Existing generated question code.", assumptions: [], warnings: [], confidence: 1,
      });
      const queued = await window.getgo.startDynamicQuestionAiJob({
        operation,
        question: record,
        currentSummary,
        context,
        diagnostics,
        instructions: requestInstructions,
        route: new URL(route, "app://getgo").pathname,
      });
      activeJobId.current = queued.id;
      const completed = await waitForJob(queued.id);
      activeJobId.current = null;
      if (completed.status === "cancelled") throw new Error("AI request cancelled.");
      if (completed.status !== "completed" || !completed.result)
        throw new Error(completed.error ?? "AI job failed without a result.");
      if (mode === "generate" || regenerate) {
        const result = completed.result as DynamicQuestionProposalResult;
        if (version !== requestVersion.current) return;
        failureDynamic = {
          paramsGeneratorTs: result.proposal.paramsGeneratorTs,
          questionGeneratorTs: result.proposal.questionGeneratorTs,
          explanationGeneratorTs: result.proposal.explanationGeneratorTs,
          originParamsTs: result.proposal.originParamsTs,
        };
        await applyGenerated(result, startedAt, version, regenerate);
        if (version !== requestVersion.current) return;
        toast.show({
          title: regenerate ? "Question regenerated" : "AI proposal applied",
          description:
            result.proposal.warnings[0] ?? result.proposal.explanation,
        });
        clearLastAiAttempt(attemptStorageKey);
        setLastAttemptError(null);
      } else {
        const result = completed.result as DynamicQuestionFixResult;
        if (version !== requestVersion.current) return;
        await applyFixed(result, startedAt, version);
        toast.show({
          title: "AI fix applied",
          description: result.summary.warnings[0] ?? result.explanation,
        });
        clearLastAiAttempt(attemptStorageKey);
        setLastAttemptError(null);
      }
      onDraftJobChange?.(completed.id);
      setInstructions("");
    } catch (cause) {
      if (version !== requestVersion.current) return;
      let formattedFailure = cause instanceof AiSourceSyntaxError
        ? { summary: cause.message, detail: cause.detail }
        : generationErrorDetail(cause);
      if (!(cause instanceof AiSourceSyntaxError) && failureDynamic) {
        try {
          const source = QuizTsService.composeTemplateSource(failureDynamic);
          formattedFailure = generationErrorDetail(cause, {
            source,
            sections: QuizTsService.getTemplateEditorSectionsRecovering(source),
          });
        } catch {
          /* Keep the useful generic error if the invalid template cannot be mapped. */
        }
      }
      const message = formattedFailure.summary;
      const failedAttempt: LastAiAttemptError = {
        message,
        detail: formattedFailure.detail,
        request: {
          operation,
          instructions: requestInstructions,
          regenerate,
          startedAt: new Date(startedAt).toISOString(),
          durationMs: Date.now() - startedAt,
        },
      };
      saveLastAiAttempt(attemptStorageKey, failedAttempt);
      setLastAttemptError(failedAttempt);
      if (cause instanceof ProtectedQuestionConflict) {
        toast.show({
          title: previewCopy.title,
          description: previewCopy.description,
          variant: "info",
        });
        return;
      }
      console.error(`[GetGo Tools][AI ${mode}]`, cause);
      toast.show({
        title:
          message === "AI request cancelled."
            ? "AI request cancelled"
            : `AI ${mode} failed`,
        description: message,
        variant: message === "AI request cancelled." ? "info" : "error",
      });
    } finally {
      activeJobId.current = null;
      setCommandHeld(false);
      if (version === requestVersion.current) {
        requestInFlight.current = false;
        setBusy(false);
      }
    }
  }
  async function applyRejectedFix() {
    if (!rejectedFix) return;
    onApply(await formatQuestionCode(rejectedFix.candidate) as ContestQuizQuestionRecord);
    setRejectedFix(null);
    setInstructions("");
    toast.show({
      title: previewCopy.applied,
      description: previewCopy.appliedDescription,
    });
  }
  function discardRejectedFix() {
    setRejectedFix(null);
    toast.show({
      title: previewCopy.discarded,
      description: previewCopy.discardedDescription,
      variant: "info",
    });
  }
  function cancel() {
    if (!window.confirm("Cancel the AI request currently in progress?")) return;
    requestVersion.current += 1;
    requestInFlight.current = false;
    setBusy(false);
    toast.show({
      title: "AI request cancelled",
      description:
        "The request was dismissed. Any late result will be ignored.",
      variant: "info",
    });
    const jobId = activeJobId.current;
    activeJobId.current = null;
    if (jobId) void window.getgo.cancelBackgroundJob(jobId).catch(() => undefined);
  }
  // Promptless mode owns a form inside its popover. Keeping this wrapper as a
  // form would create nested forms and dispatch the same submit twice.
  const FormElement = withinForm || promptless ? "div" : "form";
  const hasStoredResult = Boolean(record.aiResponse || record.aiFixHistory?.length);
  const openLastResult = () => {
    if (lastAttemptError) setLastAttemptErrorOpen(true);
    else onHistoryOpen();
  };
  const retryLastAttempt = () => {
    if (!lastAttemptError || busy) return;
    const { request } = lastAttemptError;
    setLastAttemptErrorOpen(false);
    setInstructions(request.instructions);
    void submit(undefined, request.regenerate, request.instructions);
  };
  const lastAttemptOperationLabel = lastAttemptError
    ? editorCopy[
        lastAttemptError.request.operation === "generate"
          ? "aiRequestGenerate"
          : lastAttemptError.request.operation === "regenerate"
            ? "aiRequestRegenerate"
            : "aiRequestFix"
      ]
    : "";
  if (headless) return null;
  return (
    <ui.Panel
      className={`ai-generator-panel ai-generator-compact ${busy ? "is-processing" : ""}`}
    >
      <FormElement
        className="ai-generator-form"
        onSubmit={withinForm ? undefined : submit}
      >
        {busy ? (
          <DynamicQuestionAiProcessing
            label={mode === "generate"
              ? "Generating question code…"
              : regenerationIntent
                ? "Regenerating question code…"
                : "Fixing question code…"}
            elapsed={elapsed}
            onCancel={cancel}
          />
        ) : (
          <>
            <div className="ai-generator-input-row">
              {!promptless && <textarea
                  ref={instructionsRef}
                  aria-label="AI instructions"
                  autoFocus={mode === "fix"}
                  rows={1}
                  value={instructions}
                  placeholder={
                    mode === "generate"
                      ? "Describe the dynamic question you want…"
                      : "Describe what the AI should fix…"
                  }
                  onChange={(event) => setInstructions(event.target.value)}
                />}
              <span className="ai-generator-action-group">
                {leadingActions}
                {promptless ? <PromptlessDynamicAiAction locale={locale}
                  commandHeld={commandHeld} instructions={instructions}
                  onInstructionsChange={setInstructions}
                  onFix={() => void submit()} onRegenerate={() => void submit(undefined, true)}
                  hasLastResult={Boolean(lastAttemptError || hasStoredResult)}
                  onLastResult={openLastResult}
                /> : <ui.Button
                  icon={
                    mode === "generate" || regenerationIntent ? (
                      <Sparkles size={15} />
                    ) : (
                      <Wrench size={15} />
                    )
                  }
                  type={withinForm ? "button" : "submit"}
                  variant="solid"
                  onClick={withinForm ? () => void submit() : undefined}
                >
                  {mode === "generate"
                      ? "Generate"
                      : regenerationIntent
                        ? "Regenerate"
                        : "Fix code"}
                </ui.Button>}
                {(lastAttemptError || hasStoredResult) && (
                  <ui.Button
                    className="ai-history-button"
                    variant={promptless ? "outline" : "icon"}
                    icon={promptless ? <History size={16} /> : undefined}
                    title={editorCopy.lastAiResult}
                    aria-label={editorCopy.lastAiResult}
                    onClick={openLastResult}
                  >
                    {promptless ? editorCopy.lastAiResult : <History size={16} />}
                  </ui.Button>
                )}
              </span>
              {trailingActions && <span className="ai-generator-action-group is-trailing">
                {trailingActions}
              </span>}
            </div>
            {mode === "fix" && diagnostics.length > 0 && (
              <span className="ai-generator-diagnostics">
                {diagnostics.length} editor diagnostic
                {diagnostics.length === 1 ? "" : "s"} will be included.
              </span>
            )}
          </>
        )}
      </FormElement>
      {rejectedFix && (
        <section
          className="ai-fix-rejected-preview"
          aria-label={previewCopy.title}
        >
          <header>
            <div>
              <h3>{previewCopy.title}</h3>
              <p>{previewCopy.description}</p>
            </div>
            <span>
              {previewCopy.changed.replace(
                "{fields}",
                rejectedFix.changedFields.join(", "),
              )}
            </span>
          </header>
          <ui.QuestionPreview
            question={rejectedFix.question}
            manifestPath={manifestPath}
            supportedLanguages={supportedLanguages}
            density="compact"
          />
          <div className="ai-fix-protected-diff">
            {rejectedFix.changedFields.map((field) => (
              <section key={field}>
                <h4>{field}</h4>
                <div>
                  <article>
                    <strong>{previewCopy.current}</strong>
                    <pre>{displayProtectedValue(rejectedFix.original[field])}</pre>
                  </article>
                  <article>
                    <strong>{previewCopy.proposed}</strong>
                    <pre>{displayProtectedValue(rejectedFix.generated[field])}</pre>
                  </article>
                </div>
              </section>
            ))}
          </div>
          <footer className="ai-fix-conflict-actions">
            <ui.Button
              icon={<X size={15} />}
              variant="outline"
              color="neutral"
              onClick={discardRejectedFix}
            >
              {previewCopy.discard}
            </ui.Button>
            <ui.Button
              icon={<Check size={15} />}
              variant="solid"
              onClick={() => void applyRejectedFix()}
            >
              {previewCopy.apply}
            </ui.Button>
          </footer>
        </section>
      )}
      {lastAttemptErrorOpen && lastAttemptError && (
        <ui.DialogFrame
          title={editorCopy.lastAiResult}
          presentation="modal"
          busy={false}
          error={null}
          footer={<>
            <ui.Button
              variant="outline"
              color="neutral"
              onClick={() => setLastAttemptErrorOpen(false)}
            >
              {editorCopy.aiCloseResult}
            </ui.Button>
            <ui.Button
              icon={<RefreshCcw size={16} />}
              variant="solid"
              onClick={retryLastAttempt}
            >
              {editorCopy.retryAiRequest}
            </ui.Button>
          </>}
          onClose={() => setLastAttemptErrorOpen(false)}
          onSubmit={(event) => event.preventDefault()}
        >
          <div className="ai-last-attempt-error">
            <section className="ai-last-attempt-summary">
              <strong>{editorCopy.aiAttemptFailed}</strong>
              <dl>
                <div>
                  <dt>{editorCopy.aiRequestType}</dt>
                  <dd>{lastAttemptOperationLabel}</dd>
                </div>
                <div>
                  <dt>{editorCopy.aiAttemptedAt}</dt>
                  <dd>{new Intl.DateTimeFormat(
                    locale === "vi" ? "vi-VN" : "en-US",
                    { dateStyle: "medium", timeStyle: "medium" },
                  ).format(new Date(lastAttemptError.request.startedAt))}</dd>
                </div>
                <div>
                  <dt>{editorCopy.aiProcessingTime}</dt>
                  <dd>{(lastAttemptError.request.durationMs / 1000).toFixed(1)}s</dd>
                </div>
              </dl>
            </section>
            <section className="ai-last-attempt-instructions">
              <strong>{editorCopy.aiRequestComment}</strong>
              <pre>{lastAttemptError.request.instructions || editorCopy.aiRequestNoComment}</pre>
            </section>
            <ui.ErrorFrame message={lastAttemptError.message} />
            <details>
              <summary>{editorCopy.aiErrorDetails}</summary>
              <pre>{lastAttemptError.detail}</pre>
            </details>
          </div>
        </ui.DialogFrame>
      )}
    </ui.Panel>
  );
}
