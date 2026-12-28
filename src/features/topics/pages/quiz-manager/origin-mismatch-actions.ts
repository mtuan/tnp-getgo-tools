import type {
  ContestQuizQuestionRecord,
  DynamicQuestionAiJob,
  DynamicQuestionAiJobInput,
  DynamicQuestionFixResult,
} from "../../../../shared/domain/models";
import { matchStaticQuestionCommand } from "../../../ai/domain/conversation-commands";
import { formatAuthoringChoice, questionService, type RuntimeQuestion } from "../../../quiz-editor/components/question-service";
import { formatQuestionCode } from "../../../quiz-editor/domain/question-dynamics";
import { copyOriginField, originStaticDifferences, replaceManagerStaticFromOrigin } from "../../../quiz-editor/domain/static-dynamic-origin";
import { withQuestionStatus } from "../../../quiz-editor/domain/question-status";
import { resetDynamicReviewDraft } from "../../../v2/pages/dynamic-review-draft";
import type { QuestionSaveFailure } from "../../domain/question-batch-save";

type SaveQuestion = (record: ContestQuizQuestionRecord) => Promise<ContestQuizQuestionRecord>;
type SaveQuestions = (records: ContestQuizQuestionRecord[],
  onFailure?: QuestionSaveFailure<ContestQuizQuestionRecord>) => Promise<ContestQuizQuestionRecord[]>;
type Failure = { record: ContestQuizQuestionRecord; message: string };

function reviewed(record: ContestQuizQuestionRecord, staticReviewed: boolean, dynamicReviewed: boolean) {
  return withQuestionStatus({
    ...record,
    reviewStages: { static: staticReviewed, dynamic: dynamicReviewed },
  }, staticReviewed && dynamicReviewed ? "verified" : "pending");
}

export async function acceptDynamicOrigin({ record, origin, trulyDynamic, save }: {
  record: ContestQuizQuestionRecord;
  origin: RuntimeQuestion;
  trulyDynamic: boolean;
  save: SaveQuestion;
}) {
  const changed = await save(replaceManagerStaticFromOrigin(record, origin));
  return save(reviewed(changed, true, trulyDynamic
    ? Boolean(record.reviewStages?.dynamic)
    : true));
}

/** Saves every Static checkpoint in one batch, then every reviewed result in a second batch. A question that fails is left out. */
export async function acceptDynamicOriginForAll({ items, saveMany }: {
  items: Array<{ record: ContestQuizQuestionRecord; origin: RuntimeQuestion; trulyDynamic: boolean }>;
  saveMany: SaveQuestions;
}) {
  const failures: Failure[] = [];
  const onFailure = (record: ContestQuizQuestionRecord, message: string) => { failures.push({ record, message }); };
  const byNumber = new Map(items.map(item => [String(item.record.question_no), item]));
  const checkpoints = await saveMany(items.map(item => replaceManagerStaticFromOrigin(item.record, item.origin)), onFailure);
  const saved = checkpoints.length ? await saveMany(checkpoints.map(checkpoint => {
    const item = byNumber.get(String(checkpoint.question_no))!;
    return reviewed(checkpoint, true, item.trulyDynamic ? Boolean(item.record.reviewStages?.dynamic) : true);
  }), onFailure) : [];
  return { saved, failures };
}

const remainingDifferences = (origin: RuntimeQuestion, record: ContestQuizQuestionRecord) =>
  originStaticDifferences(origin, questionService.loadStatic(record).question, formatAuthoringChoice);

/** Keeps Dynamic for one field: copies it into Static, and marks the question reviewed once nothing differs. */
export async function acceptDynamicField({ record, origin, path, trulyDynamic, save }: {
  record: ContestQuizQuestionRecord;
  origin: RuntimeQuestion;
  path: string;
  trulyDynamic: boolean;
  save: SaveQuestion;
}) {
  const changed = copyOriginField(withQuestionStatus({
    ...record,
    reviewStages: { static: false, dynamic: Boolean(record.reviewStages?.dynamic) },
  }, "pending"), origin, path);
  if (remainingDifferences(origin, changed).length) return save(changed);
  return acceptDynamicOrigin({ record, origin, trulyDynamic, save });
}

/** Keeps Static for one field of a fixed template: regenerates the template from Dynamic output with that field taken from Static. */
export async function acceptStaticField({ record, origin, path, sharedCode, save }: {
  record: ContestQuizQuestionRecord;
  origin: RuntimeQuestion;
  path: string;
  sharedCode: string;
  save: SaveQuestion;
}) {
  const target = copyOriginField(replaceManagerStaticFromOrigin(record, origin), record, path);
  const reset = await resetDynamicReviewDraft(target) as ContestQuizQuestionRecord;
  const { dynamicValidation: _dynamicValidation, ...rest } = record;
  const candidate = withQuestionStatus({
    ...rest,
    advancedDynamic: reset.advancedDynamic,
    reviewStages: { static: Boolean(record.reviewStages?.static), dynamic: false },
  }, "pending") as ContestQuizQuestionRecord;
  const generated = await questionService.generateDynamic(candidate, true, sharedCode);
  const remaining = remainingDifferences(generated.question, candidate);
  if (remaining.some(difference => difference.path === path))
    throw new Error("Regenerated dynamic template did not reproduce the Static field.");
  return save(remaining.length ? candidate : reviewed(candidate, true, true));
}

async function fixedTemplateRecord(record: ContestQuizQuestionRecord, sharedCode: string) {
  const reset = await resetDynamicReviewDraft(record) as ContestQuizQuestionRecord;
  const origin = await questionService.generateDynamic(reset, true, sharedCode);
  if (originStaticDifferences(origin.question, questionService.loadStatic(reset).question, formatAuthoringChoice).length)
    throw new Error("Reset dynamic question did not reproduce Static.");
  return reviewed(reset, true, true);
}

export async function acceptStaticForFixedTemplate({ record, sharedCode, save }: {
  record: ContestQuizQuestionRecord;
  sharedCode: string;
  save: SaveQuestion;
}) {
  return save(await fixedTemplateRecord(record, sharedCode));
}

/** Prepares every fixed-template reset in parallel and saves the successful ones in one batch. */
export async function acceptStaticForFixedTemplates({ records, sharedCode, saveMany }: {
  records: ContestQuizQuestionRecord[];
  sharedCode: string;
  saveMany: SaveQuestions;
}) {
  const results = await Promise.allSettled(records.map(record => fixedTemplateRecord(record, sharedCode)));
  const ready = results.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
  const failures: Failure[] = results.flatMap((result, index) => result.status === "rejected" ? [{
    record: records[index],
    message: result.reason instanceof Error ? result.reason.message : String(result.reason),
  }] : []);
  const saved = ready.length
    ? await saveMany(ready, (record, message) => { failures.push({ record, message }); })
    : [];
  return { saved, failures };
}

function currentSummary(record: ContestQuizQuestionRecord): NonNullable<DynamicQuestionAiJobInput["currentSummary"]> {
  const proposal = record.aiFixHistory?.at(-1)?.proposal ?? record.aiResponse?.proposal;
  return {
    parameterizedValues: proposal?.parameterizedValues ?? [],
    explanation: proposal?.explanation ?? "Existing generated question code.",
    assumptions: proposal?.assumptions ?? [],
    warnings: proposal?.warnings ?? [],
    confidence: proposal?.confidence ?? 1,
  };
}

async function waitForJob(id: string) {
  for (;;) {
    const job = await window.getgo.getDynamicQuestionAiJob(id);
    if (!job) throw new Error("The AI reconciliation job could not be found.");
    if (!["queued", "running", "paused"].includes(job.status)) return job;
    await new Promise(resolve => window.setTimeout(resolve, 750));
  }
}

function confidentResult(job: DynamicQuestionAiJob): DynamicQuestionFixResult {
  if (job.status !== "completed" || !job.result)
    throw new Error(job.error ?? "AI reconciliation did not complete.");
  if (job.previewConflicts?.length) throw new Error(job.previewConflicts.join("\n"));
  const result = job.result as DynamicQuestionFixResult;
  const allowed = new Set(["questionGeneratorTs", "explanationGeneratorTs", "originParamsTs"]);
  if (result.summary.confidence < 0.9 || result.summary.warnings.length
    || !result.changes.length || result.changes.some(change => !allowed.has(change.field))
    || result.staticQuestionChanges?.length)
    throw new Error("AI could not produce a sufficiently confident dynamic-only reconciliation.");
  return result;
}

export async function acceptStaticForDynamicQuestion({ record, sharedCode, route, context, save }: {
  record: ContestQuizQuestionRecord;
  sharedCode: string;
  route: string;
  context: Record<string, unknown>;
  save: SaveQuestion;
}) {
  if (!record.advancedDynamic) throw new Error("This question has no dynamic generator.");
  const startedAt = Date.now();
  const queued = await window.getgo.startDynamicQuestionAiJob({
    operation: "fix",
    question: record,
    currentSummary: currentSummary(record),
    context: {
      ...context,
      quizSharedCode: sharedCode,
      dynamicCodeConversation: true,
      dynamicConversationInstruction: matchStaticQuestionCommand.instruction,
    },
    instructions: matchStaticQuestionCommand.name,
    route,
  });
  const job = await waitForJob(queued.id);
  try {
    const result = confidentResult(job);
    const advancedDynamic = {
      ...record.advancedDynamic,
      ...Object.fromEntries(result.changes.map(change => [change.field, change.source])),
    };
    const previousProposal = record.aiFixHistory?.at(-1)?.proposal ?? record.aiResponse?.proposal ?? {
      ...record.advancedDynamic,
      ...currentSummary(record),
    };
    const candidate = await formatQuestionCode(reviewed({
      ...record,
      advancedDynamic,
      aiFixHistory: [...(record.aiFixHistory ?? []), {
        ...result,
        proposal: { ...previousProposal, ...advancedDynamic, ...result.summary },
        generatedAt: new Date().toISOString(),
        processingTimeMs: Date.now() - startedAt,
      }],
    }, true, false)) as ContestQuizQuestionRecord;
    const origin = await questionService.generateDynamic(candidate, true, sharedCode);
    if (originStaticDifferences(origin.question, questionService.loadStatic(candidate).question, formatAuthoringChoice).length)
      throw new Error("AI reconciliation did not reproduce Static exactly.");
    for (let sample = 0; sample < 5; sample += 1)
      await questionService.generateDynamic(candidate, false, sharedCode);
    const saved = await save(candidate);
    await window.getgo.resolveDynamicQuestionAiJobDraft(job.id, "saved");
    return saved;
  } catch (cause) {
    await window.getgo.resolveDynamicQuestionAiJobDraft(job.id, "discarded").catch(() => undefined);
    throw cause;
  }
}
