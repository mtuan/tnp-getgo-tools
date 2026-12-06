import { choiceDisplayValue, displayQuestionValue } from "../domain/question-value-display";
import { questionService, type RuntimeQuestion } from "./question-service";
import { ConversationTurn } from "../../ai/components/ConversationTurn";
import { ConversationCommandSuggestions } from "../../ai/components/ConversationCommandSuggestions";
import { useConversationComposerNavigation } from "../../ai/components/useConversationComposerNavigation";
import { clearConversationCommand, clearsConversation, dynamicConversationCommands, dynamicReviewCommands, findDynamicConversationCommand, matchesDynamicOptionStructure } from "../../ai/domain/conversation-commands";
import { requestsStaticQuestionEdit } from "../../ai/domain/static-question-edit-intent";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { History, ArrowUp, Code, FileDiff, Sparkles, Square, Wrench, X } from "lucide-react";
import { QuizTsService } from "@tnp/getgo-logics/authoring";
import type {
  AppSettings,
  ContestQuizQuestionRecord,
  DynamicQuestionAiJob,
  DynamicQuestionFixResult,
  DynamicQuestionProposalResult,
} from "../../../shared/domain/models";
import { withQuestionStatus } from "../../../features/quiz-editor/domain/question-status";
import { applyStaticQuestionChanges } from "../../../features/quiz-editor/domain/apply-static-question-changes";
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
import { readPreference, writePreference } from "../../../shared/ui/preferences";
import { useToast } from "../../../shared/ui/Toast";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import {
  requiresDynamicFixInstructions,
  shouldRegenerateDynamicQuestion,
} from "../domain/dynamic-ai-intent";
import { DynamicQuestionAiProcessing, elapsedLabel, QuestionAiResultDialog } from "./QuestionAiControls";
import { QuizCodeDiffViewer } from "./QuizCodeEditor";
import { PromptlessDynamicAiAction } from "./PromptlessDynamicAiAction";
const sourceKeys = [
  "paramsGeneratorTs", "questionGeneratorTs", "explanationGeneratorTs", "originParamsTs",
] as const;
type SourceKey = (typeof sourceKeys)[number];

function jobProcessingTime(job: DynamicQuestionAiJob): number | undefined {
  if (!job.startedAt || !job.finishedAt) return;
  const elapsed = Date.parse(job.finishedAt) - Date.parse(job.startedAt);
  return Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : undefined;
}

function changedSourceKeys(previous: ContestQuizQuestionRecord, next: ContestQuizQuestionRecord): SourceKey[] {
  return sourceKeys.filter(key =>
    (previous.advancedDynamic?.[key] ?? "").trim() !== (next.advancedDynamic?.[key] ?? "").trim());
}

function unchangedQuestionContent(before: RuntimeQuestion, after: RuntimeQuestion): boolean {
  const content = ({ answer, ...question }: RuntimeQuestion) => {
    const { choices, correct, otherChoiceKey, fixed: _fixed, unit, ...answerSettings } = answer;
    const correctValue = typeof correct === "string" && choices && Object.hasOwn(choices, correct)
      ? renderedOption(answer, correct, choices[correct]) : correct;
    const otherChoice = otherChoiceKey ? choices?.[otherChoiceKey] : undefined;
    return { question, answerSettings, correctValue, otherChoice };
  };
  const canonical = (question: RuntimeQuestion) => JSON.stringify(content(question), (_key, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)))
      : value);
  return canonical(before) === canonical(after);
}

function renderedOption(answer: RuntimeQuestion["answer"], key: string, value: unknown): string {
  const displayed = choiceDisplayValue(value, key === answer.otherChoiceKey ? undefined : answer.unit);
  return [displayQuestionValue(displayed.value), displayed.trailingUnit].filter(Boolean).join(" ");
}

function hasNewDistractor(before: RuntimeQuestion["answer"], after: RuntimeQuestion["answer"]): boolean {
  const previous = new Set(Object.entries(before.choices ?? {}).map(([key, value]) => renderedOption(before, key, value)));
  return Object.entries(after.choices ?? {}).some(([key, value]) =>
    key !== after.correct && key !== after.otherChoiceKey && !previous.has(renderedOption(after, key, value)));
}

const hasExplanationContent = (value: unknown): boolean => {
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.some(hasExplanationContent);
  if (value && typeof value === "object")
    return Object.values(value).some(hasExplanationContent);
  return false;
};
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
  diagnostics,
  quizSharedCode,
  hasGeneratedExplanation = false,
  onApply,
  onHistoryOpen,
  withinForm = false,
  promptless = false,
  conversation,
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
  diagnostics: string[];
  quizSharedCode?: string;
  hasGeneratedExplanation?: boolean;
  onApply(record: ContestQuizQuestionRecord): void;
  onHistoryOpen(): void;
  withinForm?: boolean;
  promptless?: boolean;
  conversation?: { open: boolean; target: HTMLDivElement | null; exclusive?: boolean; toggle(): void; discardDraft?(): Promise<void>;
    reviewActions?: { reset(): Promise<boolean>; verify(): Promise<boolean> }; };
  leadingActions?: ReactNode;
  trailingActions?: ReactNode;
  route: string;
  headless?: boolean;
  regenerateRequest?: number;
  onBusyChange?(busy: boolean): void;
  onDraftJobChange?(jobId: string, previous: ContestQuizQuestionRecord): void;
}) {
  const toast = useToast();
  const editorCopy = (locale === "vi" ? vi : en).quizCompare;
  const mode = conversation && record.advancedDynamic ? "fix" :
    record.aiResponse ||
    (Array.isArray(record.aiFixHistory) && record.aiFixHistory.length > 0) ||
    hasExplanationContent(record.explanation) ||
    hasGeneratedExplanation
      ? "fix"
      : "generate";
  const [instructions, setInstructions] = useState("");
  const [commandsDismissed, setCommandsDismissed] = useState(false);
  const conversationComposer = useRef<HTMLFormElement>(null);
  const localCommands = conversation?.reviewActions ? dynamicReviewCommands : [];
  const suggestedCommands = !commandsDismissed && /^\/[^\s]*$/.test(instructions)
    ? [...dynamicConversationCommands, ...localCommands, clearConversationCommand].filter(command =>
      command.name.startsWith(instructions)
      && !clearsConversation(instructions) && !localCommands.some(local => local.name === instructions)) : [];
  const insertCommand = (name: string) => {
    setInstructions(name + " ");
    window.requestAnimationFrame(() => {
      const input = conversationComposer.current?.querySelector("textarea");
      if (!input) return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
  };
  const conversationKey = `dynamic-ai-conversation:${new URL(route, "app://getgo").pathname}`;
  const isConversation = Boolean(conversation);
  const clearKey = `${conversationKey}:cleared`;
  const [turns, setTurns] = useState<Array<{ request: string; jobId?: string; reply?: string; changedFields?: SourceKey[]; durationMs?: number }>>(
    () => isConversation ? readPreference(conversationKey, []) : [],
  );
  const requestHistory = turns.map(turn => turn.request).filter(Boolean);
  const composerNavigation = useConversationComposerNavigation({
    value: instructions,
    history: requestHistory,
    commandCount: suggestedCommands.length,
    onValueChange: setInstructions,
  });
  useEffect(() => {
    if (isConversation) writePreference(conversationKey, turns);
  }, [conversationKey, isConversation, turns]);
  const completeRestoredTurn = (job: DynamicQuestionAiJob, reply: string, changedFields?: SourceKey[]) => {
    if (job.input.context.dynamicCodeConversation !== true
      || Date.parse(job.createdAt) <= readPreference(clearKey, 0)) return;
    const durationMs = jobProcessingTime(job);
    setTurns(current => {
      const linked = current.findIndex(turn => turn.jobId === job.id);
      const fromEnd = current.slice().reverse().findIndex(turn =>
        !turn.jobId && (!turn.reply || changedFields !== undefined) && turn.request === job.input.instructions);
      const index = linked >= 0 ? linked : fromEnd >= 0 ? current.length - 1 - fromEnd : -1;
      if (index < 0) return changedFields === undefined ? current : [
        ...current, { request: job.input.instructions, jobId: job.id, reply, changedFields, durationMs },
      ];
      return current.map((turn, i) => i === index ? { ...turn, jobId: job.id, reply, changedFields, durationMs } : turn);
    });
  };
  const conversationEnd = useRef<HTMLDivElement>(null);
  useEffect(() => { conversationEnd.current?.scrollIntoView({ block: "nearest" }); }, [turns, conversation?.open]);
  const [codeDiff, setCodeDiff] = useState<{
    jobId: string;
    fields?: Array<{ key: SourceKey; before: string; after: string }>;
    error?: string;
  } | null>(null);
  const [discardingDraft, setDiscardingDraft] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [jobProgress, setJobProgress] = useState<Pick<DynamicQuestionAiJob, "id" | "status" | "startedAt"> | null>(null);
  const [regenerating, setRegenerating] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const attemptStorageKey = lastAiAttemptStorageKey(context, record.question_no);
  const [lastAttemptError, setLastAttemptError] = useState<LastAiAttemptError | null>(
    () => loadLastAiAttempt(attemptStorageKey),
  );
  const [lastAttemptErrorOpen, setLastAttemptErrorOpen] = useState(false);
  const regenerationIntent = shouldRegenerateDynamicQuestion(
    mode,
    instructions,
  );
  const instructionsRef = useRef<HTMLTextAreaElement>(null);
  const requestVersion = useRef(0);
  const requestInFlight = useRef(false);
  const activeJobId = useRef<string | null>(null);
  const stoppedRequestVersion = useRef<number | undefined>(undefined);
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
      if (version !== requestVersion.current) return;
      const questionJobs = jobs.filter(job => job.input.route === url.pathname);
      const completedJobs = new Map(questionJobs.filter(job => job.status === "completed")
        .map(job => [job.id, job]));
      setTurns(current => current.map(turn => {
        const job = turn.jobId ? completedJobs.get(turn.jobId) : undefined;
        return job && turn.durationMs === undefined ? { ...turn, durationMs: jobProcessingTime(job) } : turn;
      }));
      for (const job of questionJobs) {
        if (job.status === "completed" && job.operation === "fix"
          && (job.result as DynamicQuestionFixResult | undefined)?.changes.length === 0
          && !(job.result as DynamicQuestionFixResult | undefined)?.staticQuestionChanges?.length)
          completeRestoredTurn(job, (job.result as DynamicQuestionFixResult).explanation);
        if (job.status === "failed") completeRestoredTurn(job, job.error ?? editorCopy.aiResultLoadFailed);
        if (job.status === "cancelled") completeRestoredTurn(job, editorCopy.aiConversationStopped);
      }
      const jobId = requestedJobId
        ?? jobs.find((job) => ["queued", "running", "paused"].includes(job.status) && job.input.route === url.pathname)?.id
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
      if (job.draftStatus === "discarded" || job.draftStatus === "saved") return;
      if (job.status === "cancelled") {
        completeRestoredTurn(job, editorCopy.aiConversationStopped);
        return;
      }
      if (job.status !== "completed" || !job.result) {
        completeRestoredTurn(job, job.error ?? editorCopy.aiResultLoadFailed);
        throw new Error(job.error ?? "The AI job did not produce a result.");
      }
      const startedAt = Date.parse(job.startedAt ?? job.createdAt);
      const startedFrom = job.input.question as ContestQuizQuestionRecord;
      const previous: ContestQuizQuestionRecord = {
        ...record,
        advancedDynamic: startedFrom.advancedDynamic,
        aiResponse: startedFrom.aiResponse,
        aiFixHistory: startedFrom.aiFixHistory,
        reviewStages: { static: Boolean(record.reviewStages?.static), dynamic: Boolean(startedFrom.reviewStages?.dynamic) },
      };
      const changes = job.operation === "fix"
        ? await applyFixed(job, startedAt, version, previous)
        : await applyGenerated(
          job.result as DynamicQuestionProposalResult,
          startedAt,
          version,
          job.operation === "regenerate",
          previous,
        );
      if (version !== requestVersion.current) return;
      const explanation = job.operation === "fix"
        ? (job.result as DynamicQuestionFixResult).explanation : (job.result as DynamicQuestionProposalResult).proposal.explanation;
      completeRestoredTurn(job, explanation || editorCopy.aiConversationDraftReady, changes);
      onDraftJobChange?.(job.id, previous);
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
    if (!busy) {
      setElapsed(0);
      return;
    }
    const startedAt = jobProgress?.status === "running" && jobProgress.startedAt
      ? Date.parse(jobProgress.startedAt) : Date.now();
    const tick = () => setElapsed(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    tick();
    const timer = window.setInterval(
      tick,
      250,
    );
    return () => window.clearInterval(timer);
  }, [busy, jobProgress?.status, jobProgress?.startedAt]);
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
    previous = record,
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
        ...previous,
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
    const draft = await formatQuestionCode(candidate) as ContestQuizQuestionRecord;
    if (version !== requestVersion.current) return;
    onApply(draft);
    return changedSourceKeys(previous, draft);
  }

  async function applyFixed(
    job: DynamicQuestionAiJob,
    startedAt: number,
    version: number,
    previous = record,
  ) {
    const result = job.result as DynamicQuestionFixResult;
    const optionsOnly = findDynamicConversationCommand(job.input.instructions)?.name === "/dynamic-options";
    const history = Array.isArray(previous.aiFixHistory) ? previous.aiFixHistory : [];
    const currentProposal = history.at(-1)?.proposal ?? previous.aiResponse?.proposal ?? {
      ...previous.advancedDynamic!,
      parameterizedValues: [], explanation: "Existing generated question code.",
      assumptions: [], warnings: [], confidence: 1,
    };
    let draft: ContestQuizQuestionRecord;
    try {
      const changed = Object.fromEntries(await Promise.all(result.changes.map(async (change) => [
        change.field,
        await formatSource(change.field, change.source),
      ])));
      if (version !== requestVersion.current) return;
      if (optionsOnly && result.changes.some(({ field }) =>
        field !== "questionGeneratorTs" && changed[field] !== previous.advancedDynamic?.[field]?.trim()))
        throw new Error(editorCopy.aiDynamicOptionsContentChanged);
      const staticDraft = applyStaticQuestionChanges(previous,
        requestsStaticQuestionEdit(job.input.instructions) ? result.staticQuestionChanges : []);
      const advancedDynamic = { ...staticDraft.advancedDynamic!, ...changed };
      const proposal = { ...currentProposal, ...advancedDynamic, ...result.summary };
      const candidate = withQuestionStatus({
        ...staticDraft,
        advancedDynamic,
        aiFixHistory: [...history, {
          ...result, proposal, generatedAt: new Date().toISOString(),
          processingTimeMs: Date.now() - startedAt,
        }],
      }, "pending");
      draft = optionsOnly ? candidate : await formatQuestionCode(candidate) as ContestQuizQuestionRecord;
      if (optionsOnly) {
        const staticAnswer = questionService.loadStatic(previous).question.answer;
        for (const useOrigin of [true, false, false]) {
          if (version !== requestVersion.current) return;
          const generated = await questionService.generateDynamic(draft, useOrigin, quizSharedCode);
          if (!matchesDynamicOptionStructure(staticAnswer, generated.question.answer))
            throw new Error(editorCopy.aiDynamicOptionsMismatch);
          const baseline = useOrigin ? previous : {
            ...previous,
            advancedDynamic: {
              ...previous.advancedDynamic!,
              originParamsTs: JSON.stringify(generated.params ?? {}),
            },
          };
          const original = await questionService.generateDynamic(baseline, true, quizSharedCode);
          if (!unchangedQuestionContent(original.question, generated.question))
            throw new Error(editorCopy.aiDynamicOptionsContentChanged);
          if (!useOrigin && !hasNewDistractor(original.question.answer, generated.question.answer))
            throw new Error(editorCopy.aiDynamicOptionsNoDistractors);
        }
      }
    } catch (cause) {
      if (optionsOnly && version === requestVersion.current) {
        await window.getgo.resolveDynamicQuestionAiJobDraft(job.id, "discarded");
        completeRestoredTurn(job, cause instanceof Error ? cause.message : String(cause));
      }
      throw cause;
    }
    if (version !== requestVersion.current) return;
    onApply(draft);
    return changedSourceKeys(previous, draft);
  }

  async function showCodeChanges(jobId: string) {
    setCodeDiff({ jobId });
    try {
      const job = await window.getgo.getDynamicQuestionAiJob(jobId);
      if (!job?.result || job.status !== "completed") throw new Error(editorCopy.aiResultLoadFailed);
      const previous = job.input.question as ContestQuizQuestionRecord;
      const entries = job.operation === "fix"
        ? (job.result as DynamicQuestionFixResult).changes.map(change => [change.field, change.source] as const)
        : sourceKeys.map(key => [key, (job.result as DynamicQuestionProposalResult).proposal[key]] as const);
      const formatted = await Promise.all(entries.map(async ([key, source]) =>
        [key, await formatSource(key, source ?? "")] as const));
      const optionsOnly = findDynamicConversationCommand(job.input.instructions)?.name === "/dynamic-options";
      const next = {
        ...previous,
        advancedDynamic: {
          ...previous.advancedDynamic,
          ...Object.fromEntries(formatted),
        } as NonNullable<ContestQuizQuestionRecord["advancedDynamic"]>,
      };
      const displayed = optionsOnly ? next : await formatQuestionCode(next) as ContestQuizQuestionRecord;
      const fields = changedSourceKeys(previous, displayed).map(key => ({
        key,
        before: previous.advancedDynamic?.[key] ?? "",
        after: displayed.advancedDynamic?.[key] ?? "",
      }));
      setCodeDiff(current => current?.jobId === jobId ? { jobId, fields } : current);
    } catch (cause) {
      const error = cause instanceof Error ? cause.message : String(cause);
      setCodeDiff(current => current?.jobId === jobId ? { jobId, error } : current);
    }
  }

  async function waitForJob(jobId: string): Promise<DynamicQuestionAiJob> {
    const version = requestVersion.current;
    for (;;) {
      const job = await window.getgo.getDynamicQuestionAiJob(jobId);
      if (!job) throw new Error("The AI job could not be found.");
      if (version !== requestVersion.current) return job;
      setJobProgress({ id: job.id, status: job.status, startedAt: job.startedAt });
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
    if (requestInFlight.current || discardingDraft) return;
    const requestInstructions = instructionOverride === undefined
      ? instructions.trim()
      : instructionOverride;
    if (conversation && clearsConversation(requestInstructions)) {
      writePreference(clearKey, Date.now());
      setTurns([]);
      setInstructions("");
      return;
    }
    const [commandName] = requestInstructions.trim().split(/\s/, 1);
    const localCommand = localCommands.find(command => command.name === commandName);
    if (localCommand && conversation?.reviewActions) {
      requestInFlight.current = true;
      setReviewing(true);
      setInstructions("");
      const turn = turns.length;
      setTurns(current => [...current, { request: requestInstructions }]);
      let reply: string;
      try {
        const completed = await conversation.reviewActions[localCommand.action]();
        reply = completed
          ? localCommand.action === "reset" ? editorCopy.aiDynamicResetDone : editorCopy.aiDynamicVerifyDone
          : editorCopy.aiDynamicReviewIncomplete;
      } catch (cause) {
        reply = cause instanceof Error ? cause.message : String(cause);
      } finally {
        requestInFlight.current = false;
        setReviewing(false);
      }
      setTurns(current => current.map((item, index) => index === turn ? { ...item, reply } : item));
      return;
    }
    const command = conversation ? findDynamicConversationCommand(requestInstructions) : undefined;
    const regenerate = command?.regenerate === true || (instructionOverride === undefined
      ? forceRegenerate || regenerationIntent
      : forceRegenerate);
    if (requiresDynamicFixInstructions(mode, requestInstructions, regenerate)) {
      toast.show({
        title: "Fix instructions required",
        description: "Describe what the AI should repair.",
        variant: "error",
      });
      return;
    }
    const version = ++requestVersion.current;
    const conversationTurn = conversation ? turns.length : -1;
    if (conversationTurn >= 0) {
      setTurns(current => [...current, { request: requestInstructions }]);
      setInstructions("");
    }
    const reply = (message: string, changedFields?: SourceKey[], durationMs?: number) => {
      if (conversationTurn >= 0) setTurns(current => current.map((turn, index) =>
        index === conversationTurn ? { ...turn, reply: message, changedFields, durationMs } : turn));
    };
    requestInFlight.current = true;
    const startedAt = Date.now();
    const operation: AiRequestSnapshot["operation"] = regenerate
      ? "regenerate"
      : mode;
    let failureDynamic = record.advancedDynamic;
    let processingTimeMs: number | undefined;
    setRegenerating(regenerate);
    setJobProgress(null);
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
        context: conversation ? {
          ...context,
          dynamicCodeConversation: true,
          locale,
          ...(command ? { dynamicConversationInstruction: command.instruction } : {}),
          ...(command?.regenerate ? { staticExplanation: questionService.loadStatic(record).question.explanation } : {}),
          recentConversation: turns.slice(-4).map(turn => ({
            request: turn.request.slice(0, 2000), reply: turn.reply?.slice(0, 2000),
          })),
        } : context,
        diagnostics,
        instructions: requestInstructions,
        route: new URL(route, "app://getgo").pathname,
      });
      if (version !== requestVersion.current) {
        if (stoppedRequestVersion.current === version) await window.getgo.cancelBackgroundJob(queued.id);
        return;
      }
      if (conversationTurn >= 0) setTurns(current => current.map((turn, index) =>
        index === conversationTurn ? { ...turn, jobId: queued.id } : turn));
      activeJobId.current = queued.id;
      const completed = await waitForJob(queued.id);
      processingTimeMs = jobProcessingTime(completed);
      if (version !== requestVersion.current) return;
      activeJobId.current = null;
      if (completed.status === "cancelled") throw new Error("AI request cancelled.");
      if (completed.status !== "completed" || !completed.result)
        throw new Error(completed.error ?? "AI job failed without a result.");
      if (conversation && completed.operation === "fix"
        && (completed.result as DynamicQuestionFixResult).changes.length === 0
        && !(completed.result as DynamicQuestionFixResult).staticQuestionChanges?.length) {
        reply((completed.result as DynamicQuestionFixResult).explanation, undefined, processingTimeMs);
        return;
      }
      if (mode === "generate" || regenerate) {
        const result = completed.result as DynamicQuestionProposalResult;
        if (version !== requestVersion.current) return;
        failureDynamic = {
          paramsGeneratorTs: result.proposal.paramsGeneratorTs,
          questionGeneratorTs: result.proposal.questionGeneratorTs,
          explanationGeneratorTs: result.proposal.explanationGeneratorTs,
          originParamsTs: result.proposal.originParamsTs,
        };
        const changes = await applyGenerated(result, startedAt, version, regenerate);
        reply(result.proposal.explanation || editorCopy.aiConversationDraftReady, changes, processingTimeMs);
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
        const changes = await applyFixed(completed, startedAt, version, record);
        reply(result.explanation || editorCopy.aiConversationDraftReady, changes, processingTimeMs);
        toast.show({
          title: "AI fix applied",
          description: result.summary.warnings[0] ?? result.explanation,
        });
        clearLastAiAttempt(attemptStorageKey);
        setLastAttemptError(null);
      }
      if (version !== requestVersion.current) return;
      onDraftJobChange?.(completed.id, record);
      if (!conversation) setInstructions("");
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
      reply(message, undefined, processingTimeMs ?? Date.now() - startedAt);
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
      if (version === requestVersion.current) {
        activeJobId.current = null;
        setRegenerating(false);
        requestInFlight.current = false;
        setBusy(false);
      }
    }
  }
  function cancel(confirm = true) {
    if (confirm && !window.confirm("Cancel the AI request currently in progress?")) return;
    stoppedRequestVersion.current = requestVersion.current;
    requestVersion.current += 1;
    requestInFlight.current = false;
    if (conversation) setTurns(current => current.map(turn => turn.reply ? turn : { ...turn, reply: editorCopy.aiConversationStopped }));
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
  const sourceLabels: Record<SourceKey, string> = editorCopy.aiDynamicSourceFields;
  const conversationPanel = conversation?.open && conversation.target ? createPortal(
    <ui.Panel className="dynamic-code-ai-panel" title={editorCopy.aiConversationTitle}>
      <ui.PanelBody className="dynamic-code-ai-log" role="log" aria-live="polite">
        <div className="question-ai-messages">
          {turns.map((turn, index) => {
            const viewJobId = turn.changedFields?.length ? turn.jobId : undefined;
            const discardDraft = turn.jobId && turn.jobId === context.previousDynamicDraftJobId
              ? conversation.discardDraft : undefined;
            const duration = turn.reply ? turn.durationMs : undefined;
            return <ConversationTurn key={index} request={<p>{turn.request}</p>}>
              {turn.reply ? <p>{turn.reply}</p> : <div className="question-ai-progress">
                <span className="mini-spinner" aria-hidden="true" />
                <span role="status">{reviewing ? editorCopy.aiConversationWorking
                  : turn.jobId && turn.jobId === jobProgress?.id && jobProgress?.status === "running" ? editorCopy.aiConversationRunning
                  : turn.jobId && turn.jobId === jobProgress?.id && jobProgress?.status === "paused" ? editorCopy.aiConversationPaused
                  : turn.jobId && turn.jobId === jobProgress?.id && jobProgress?.status === "completed" ? editorCopy.aiConversationWorking
                  : editorCopy.aiConversationQueued}</span>
                {turn.jobId && turn.jobId === jobProgress?.id && jobProgress?.status === "running" && <time>{elapsedLabel(elapsed)}</time>}
              </div>}
              {turn.changedFields && (turn.changedFields.length > 0
                ? <p><strong>{editorCopy.aiDynamicChanges}</strong>{" · "}
                  {turn.changedFields.map(key => sourceLabels[key]).join(", ")}
                </p>
                : <p>{editorCopy.aiDynamicNoChanges}</p>)}
              {(duration !== undefined || viewJobId || discardDraft) && <div className="question-ai-reply-footer">
                {duration !== undefined && <div className="question-ai-progress">
                  <time dateTime={`PT${duration / 1000}S`}>
                    {duration < 1000 ? `${duration} ms` : elapsedLabel(Math.floor(duration / 1000))}
                  </time>
                </div>}
                {(viewJobId || discardDraft) && <div className="question-ai-reply-actions">
                  {viewJobId && <ui.Button variant="icon" icon={<FileDiff size={16} />}
                    title={editorCopy.aiViewCodeChanges} aria-label={editorCopy.aiViewCodeChanges}
                    onClick={() => void showCodeChanges(viewJobId)} />}
                  {discardDraft && <ui.Button variant="icon" icon={<X size={16} />}
                    title={editorCopy.aiDiscardDraft} aria-label={editorCopy.aiDiscardDraft}
                    disabled={busy || discardingDraft} loading={discardingDraft} onClick={async () => {
                      setDiscardingDraft(true);
                      try { await discardDraft(); }
                      finally { setDiscardingDraft(false); }
                    }} />}
                </div>}
              </div>}
            </ConversationTurn>;
          })}
          <div ref={conversationEnd} />
        </div>
      </ui.PanelBody>
      <ui.PanelBody className="dynamic-code-ai-composer">
        <form ref={conversationComposer} className="question-ai-composer" onKeyDown={event => {
          if (!busy && event.target instanceof HTMLTextAreaElement && suggestedCommands.length) {
            if (event.key === "Escape") {
              event.preventDefault();
              setCommandsDismissed(true);
              return;
            }
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const offset = event.key === "ArrowDown" ? 1 : -1;
              composerNavigation.selectAdjacentCommand(offset);
              return;
            }
            if (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing)) {
              event.preventDefault();
              insertCommand(suggestedCommands[composerNavigation.selectedCommandIndex]?.name ?? suggestedCommands[0].name);
              return;
            }
          }
          if (event.target instanceof HTMLTextAreaElement && (event.key === "ArrowUp" || event.key === "ArrowDown")
            && composerNavigation.navigateHistory(event.key === "ArrowUp" ? -1 : 1, event.target)) {
            event.preventDefault();
            return;
          }
          if (event.target instanceof HTMLTextAreaElement && event.key === "Enter"
            && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (instructions.trim() && !busy) void submit();
          }
        }} onSubmit={event => {
          event.preventDefault();
          if (instructions.trim() && !busy) void submit();
        }}>
          <ConversationCommandSuggestions commands={busy ? [] : suggestedCommands} locale={locale}
            selectedIndex={composerNavigation.selectedCommandIndex} onSelect={insertCommand} />
          <ui.Form fields={[{ name: "instructions", type: "textarea", placeholder: editorCopy.aiFixPlaceholder, maxLines: 6 }]}
            values={{ instructions }} autoFocus onChange={(_name, value) => {
              setCommandsDismissed(false); composerNavigation.resetHistory(); setInstructions(String(value ?? ""));
            }} />
          <ui.Button variant="icon" type={busy ? "button" : "submit"}
            aria-label={busy ? editorCopy.aiConversationStop : editorCopy.aiRun}
            title={busy ? editorCopy.aiConversationStop : editorCopy.aiRun}
            icon={busy ? <Square size={20} /> : <ArrowUp size={20} />}
            disabled={reviewing || discardingDraft || (!busy && !instructions.trim())} onClick={busy ? () => cancel(false) : undefined} />
        </form>
      </ui.PanelBody>
    </ui.Panel>, conversation.target,
  ) : null;
  if (headless) return null;
  return (
    <ui.Panel
      className={`ai-generator-panel ai-generator-compact${conversation?.exclusive ? " dynamic-review-editor-header" : ""}${busy ? " is-processing" : ""}`}
    >
      {conversationPanel}
      {codeDiff && <ui.DialogFrame title={editorCopy.aiViewCodeChanges} presentation="modal"
        busy={!codeDiff.fields && !codeDiff.error} error={codeDiff.error ?? null}
        onClose={() => setCodeDiff(null)} onSubmit={event => event.preventDefault()}
        footer={<ui.Button onClick={() => setCodeDiff(null)}>{editorCopy.aiCloseResult}</ui.Button>}>
        {codeDiff.fields?.length === 0 && <p>{editorCopy.aiDynamicNoChanges}</p>}
        {codeDiff.fields?.map(({ key, before, after }) => <section key={key} className="ai-history-code-diff">
          <h3>{sourceLabels[key]}</h3>
          <QuizCodeDiffViewer original={before} modified={after} path={`ai-conversation/${codeDiff.jobId}-${key}`} />
        </section>)}
      </ui.DialogFrame>}
      <FormElement
        className="ai-generator-form"
        onSubmit={withinForm ? undefined : submit}
      >
        {busy && !conversation ? (
          <DynamicQuestionAiProcessing
            label={mode === "generate"
              ? "Generating question code…"
              : regenerating
                ? "Regenerating question code…"
                : "Fixing question code…"}
            elapsed={elapsed}
            onCancel={() => cancel()}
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
                {conversation ? <ui.Button variant="solid" type="button"
                  icon={conversation.exclusive && conversation.open ? <Code size={15} /> : <Sparkles size={15} />}
                  aria-expanded={conversation.open} onClick={conversation.toggle}>{conversation.exclusive && conversation.open ? editorCopy.aiCodeView : editorCopy.aiAction}</ui.Button>
                : promptless ? <PromptlessDynamicAiAction locale={locale}
                  instructions={instructions}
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
                {!conversation && (lastAttemptError || hasStoredResult) && (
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
            {!conversation && mode === "fix" && diagnostics.length > 0 && (
              <span className="ai-generator-diagnostics">
                {diagnostics.length} editor diagnostic
                {diagnostics.length === 1 ? "" : "s"} will be included.
              </span>
            )}
          </>
        )}
      </FormElement>
      {lastAttemptErrorOpen && lastAttemptError && (
        <QuestionAiResultDialog locale={locale} operation={lastAttemptOperationLabel}
          startedAt={lastAttemptError.request.startedAt} durationMs={lastAttemptError.request.durationMs}
          instructions={lastAttemptError.request.instructions} summary={editorCopy.aiAttemptFailed}
          error={lastAttemptError.message} detail={lastAttemptError.detail}
          onClose={() => setLastAttemptErrorOpen(false)} onRetry={retryLastAttempt} />
      )}
    </ui.Panel>
  );
}
