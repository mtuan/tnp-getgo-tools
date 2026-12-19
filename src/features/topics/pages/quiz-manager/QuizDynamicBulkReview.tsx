import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Check, ClipboardList, ExternalLink } from "lucide-react";
import type { AppSettings, ContestQuizQuestionRecord, QuizQuestionRecord, QuizSummary, QuizSupportedLanguage } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import { formatAuthoringChoice, questionService } from "../../../quiz-editor/components/question-service";
import { questionContentDifferences } from "../../../quiz-editor/domain/question-comparison";
import { questionReviewStageIsVerified, withQuestionStatus } from "../../../quiz-editor/domain/question-status";
import { resetDynamicReviewDraft } from "../../../v2/pages/dynamic-review-draft";
import { missingStaticReviewFields, staticReviewAnswerIssues } from "../../domain/static-review-missing-content";
import { isContextQuestion } from "../../domain/shared-context";
import { questionHasDynamicParams } from "../../../quiz-editor/domain/question-dynamics";

// Bumped after a bulk save so the embedded dynamic editor reloads its draft in place instead of keeping a stale one.
let revision = 0;
const revisionListeners = new Set<() => void>();
const bumpRevision = () => {
  revision += 1;
  revisionListeners.forEach(listener => listener());
};
const subscribeRevision = (listener: () => void) => {
  revisionListeners.add(listener);
  return () => { revisionListeners.delete(listener); };
};

/** Reloads the embedded dynamic editor after another bulk edit (such as search and replace) saved questions. */
export const reloadDynamicReviewEditors = () => bumpRevision();

/** Passes a token that changes after every bulk review save. */
export function DynamicBulkReviewRevision({ children }: { children(revision: number): ReactNode }) {
  return <>{children(useSyncExternalStore(subscribeRevision, () => revision))}</>;
}

type Copy = ReturnType<typeof copyFor>;
type SaveMany = (records: ContestQuizQuestionRecord[]) => Promise<ContestQuizQuestionRecord[]>;
type Skipped = { record: ContestQuizQuestionRecord; reason: string };
type Plan = {
  /** Every record to save, written in one batch so no question is left half-updated. */
  reviewed: ContestQuizQuestionRecord[];
  skipped: Skipped[];
  staticCount: number;
  dynamicCount: number;
};
type Result = { staticCount: number; dynamicCount: number; skippedCount: number };
type Report = Result & { skipped: SkippedRow[] };
/** A question Review all left for a person. Plain data so the last report survives closing the dialog and reloads. */
type SkippedRow = { key: string; label: string; reason: string; quizKey?: string; questionNo?: string };

const reportStorageKey = (key: string) => `getgo:bulk-review-report:${key}`;
function loadReport(key: string): Report | null {
  try {
    const value = window.localStorage.getItem(reportStorageKey(key));
    return value ? JSON.parse(value) as Report : null;
  } catch {
    return null;
  }
}
function saveReport(key: string, report: Report | null) {
  try {
    if (report?.skipped.length) window.localStorage.setItem(reportStorageKey(key), JSON.stringify(report));
    else window.localStorage.removeItem(reportStorageKey(key));
  } catch {
    // Storage is best effort; the dialog still shows the report for this run.
  }
}

const errorMessage = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
const byNumber = (a: { record: ContestQuizQuestionRecord }, b: { record: ContestQuizQuestionRecord }) =>
  Number(a.record.question_no) - Number(b.record.question_no);
const copyFor = (locale: AppSettings["locale"]) => locale === "vi" ? vi : en;

function withReviewStages(record: ContestQuizQuestionRecord, staticReviewed: boolean, dynamicReviewed: boolean): ContestQuizQuestionRecord {
  return withQuestionStatus({
    ...record,
    reviewStages: { static: staticReviewed, dynamic: dynamicReviewed },
  }, staticReviewed && dynamicReviewed ? "verified" : "pending");
}

/** Readable name for a question-comparison difference path, e.g. "answer.choices.B" -> "Choice B". */
function differenceLabel(path: string, labels: Copy["quizSearchReplace"]["fields"]) {
  const [head, first, second] = path.split(".");
  if (head === "text_en") return labels.textEn;
  if (head === "text_vn") return labels.textVi;
  if (head === "answer") return first === "choices" && second ? labels.choice.replace("{key}", second) : labels.answer;
  if (head === "explanation" && first === "en") return labels.explanationEn;
  if (head === "explanation" && first === "vi") return labels.explanationVi;
  return path;
}

async function planBulkReview(questions: ContestQuizQuestionRecord[], sharedCode: string, languages: readonly QuizSupportedLanguage[], copy: Copy,
  staticOnly = false): Promise<Plan> {
  const text = copy.dynamicBulkReview;
  const labels = copy.quizSearchReplace.fields;
  const plan: Plan = { reviewed: [], skipped: [], staticCount: 0, dynamicCount: 0 };
  await Promise.all(questions.map(async record => {
    const staticReviewed = questionReviewStageIsVerified(record, "static");
    const dynamicReviewed = questionReviewStageIsVerified(record, "dynamic");
    const context = isContextQuestion(record);
    const missing = missingStaticReviewFields(record, languages).map(field => labels[field]);
    const { invalidAnswer, emptyChoices } = staticReviewAnswerIssues(record);
    if (invalidAnswer) missing.push(labels.answer);
    missing.push(...emptyChoices.map(key => labels.choice.replace("{key}", key)));
    if (missing.length) {
      plan.skipped.push({ record, reason: text.missingFields.replace("{fields}", missing.join(", ")) });
      if (staticReviewed || (!context && dynamicReviewed))
        plan.reviewed.push(withReviewStages(record, false, context && dynamicReviewed));
      return;
    }
    const markStaticOnly = (dynamic = dynamicReviewed) => {
      if (staticReviewed && dynamic === dynamicReviewed) return;
      plan.reviewed.push(withReviewStages(record, true, dynamic));
      if (!staticReviewed) plan.staticCount += 1;
    };
    // The Static tab only reviews Static: Dynamic keeps its review state and is not generated or compared.
    if (staticOnly || context) return markStaticOnly();
    // Reviewed questions without a generator have nothing to compare.
    if (!record.advancedDynamic && dynamicReviewed) return markStaticOnly();
    try {
      // Questions without a generator, or with a fixed one that has no parameters (it only copies Static), get the same
      // reset draft the dynamic editor would start from, so a stale fixed copy follows the current Static.
      const fixedCopy = record.advancedDynamic && !questionHasDynamicParams(record.advancedDynamic);
      if (record.advancedDynamic && !fixedCopy && record.dynamicValidation?.status === "error") {
        plan.skipped.push({ record, reason: record.dynamicValidation.diagnostics[0] || text.trulyDynamicReason });
        return markStaticOnly(false);
      }
      const candidate = record.advancedDynamic && !fixedCopy ? record : await resetDynamicReviewDraft(record);
      const origin = (await questionService.generateDynamic(candidate, true, sharedCode)).question;
      // Same rule as the dynamic panel's match check, so "matches" here means the green check there. Category is a
      // section label, not question content, and the panel ignores it too.
      const differences = questionContentDifferences(origin,
        questionService.loadStatic(candidate).question, formatAuthoringChoice);
      if (!differences.length) {
        if (staticReviewed && dynamicReviewed) return;
        plan.reviewed.push(withReviewStages(candidate, true, true));
        if (!staticReviewed) plan.staticCount += 1;
        if (!dynamicReviewed) plan.dynamicCount += 1;
        return;
      }
      // Static is never overwritten from Dynamic: a mismatching dynamic version stays unreviewed for a person.
      const parts = [...new Set(differences.map(({ path }) => differenceLabel(path, labels)))];
      plan.skipped.push({ record, reason: `${text.differences.replace(/[.。]\s*$/, "")}: ${parts.slice(0, 4).join(", ")}${parts.length > 4 ? ", …" : ""}` });
      return markStaticOnly(record.advancedDynamic ? false : dynamicReviewed);
    } catch (cause) {
      plan.skipped.push({ record, reason: errorMessage(cause) });
      markStaticOnly(record.advancedDynamic ? false : dynamicReviewed);
    }
  }));
  plan.reviewed.sort((a, b) => Number(a.question_no) - Number(b.question_no));
  plan.skipped.sort(byNumber);
  return plan;
}

async function reviewAllQuestions({ questions, sharedCode, saveMany, languages, copy, staticOnly }: {
  questions: ContestQuizQuestionRecord[];
  staticOnly?: boolean;
  sharedCode: string;
  saveMany: SaveMany;
  languages: readonly QuizSupportedLanguage[];
  copy: Copy;
}): Promise<Plan> {
  const plan = await planBulkReview(questions, sharedCode, languages, copy, staticOnly);
  if (plan.reviewed.length) await saveMany(plan.reviewed);
  return plan;
}

function useBulkReviewRunner({ locale, notify, scope, storageKey, onOpen, isResolved }: {
  locale: AppSettings["locale"];
  notify: Props["notify"];
  scope: "quiz" | "topic";
  /** Where the last report is kept, e.g. the quiz manifest path or the topic id. */
  storageKey: string;
  onOpen(row: SkippedRow): void;
  /** Rows that are now fixed drop out of the saved report. */
  isResolved?(row: SkippedRow): boolean;
}) {
  const text = copyFor(locale).dynamicBulkReview;
  const [busy, setBusy] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ key: string; report: Report | null }>(() => ({ key: storageKey, report: loadReport(storageKey) }));
  const [open, setOpen] = useState(false);
  if (saved.key !== storageKey) {
    setSaved({ key: storageKey, report: loadReport(storageKey) });
    setOpen(false);
  }
  const pending = saved.report?.skipped.filter(row => !isResolved?.(row)) ?? [];
  const run = async (work: (progress: (label: string) => void) => Promise<Report>) => {
    if (!window.confirm(scope === "topic" ? text.topicConfirm : text.confirm)) return;
    setBusy("");
    try {
      const result = await work(setBusy);
      notify(text.doneTitle, text.doneDescription
        .replace("{static}", String(result.staticCount))
        .replace("{dynamic}", String(result.dynamicCount))
        .replace("{skipped}", String(result.skippedCount)));
      const report = result.skipped.length ? result : null;
      saveReport(storageKey, report);
      setSaved({ key: storageKey, report });
      setOpen(Boolean(report));
    } catch (cause) {
      notify(text.failed, errorMessage(cause), true);
    } finally {
      setBusy(null);
    }
  };
  const reopenLabel = text.skippedReopen.replace("{count}", String(pending.length));
  const view = <>
    {pending.length > 0 && <ui.Button variant="icon" color="neutral" className="quiz-ai-jobs-trigger"
      icon={<ClipboardList size={17} />} title={reopenLabel} aria-label={reopenLabel}
      disabled={busy !== null} onClick={() => setOpen(true)}>
      <span className="quiz-ai-jobs-badge quiz-bulk-review-badge" aria-hidden="true">{pending.length}</span>
    </ui.Button>}
    <ui.ProcessingOverlay open={busy !== null} title={text.processing} description={busy || undefined} showElapsed />
    {busy === null && open && pending.length > 0 && <ui.DialogFrame presentation="modal"
      title={text.skippedTitle}
      description={text.skippedDescription.replace("{count}", String(pending.length))}
      busy={false} error={null} onClose={() => setOpen(false)} onSubmit={() => setOpen(false)}
      footer={<ui.Button variant="solid" type="submit">{text.ok}</ui.Button>}>
      <ul className="quiz-bulk-review-skipped">
        {pending.map(item => <li key={item.key}>
          <div>
            <strong>{item.label}</strong>
            <span>{item.reason}</span>
          </div>
          {item.questionNo !== undefined && <ui.Button variant="icon" color="neutral" icon={<ExternalLink size={16} />}
            title={text.openQuestion} aria-label={text.openQuestion}
            onClick={() => { setOpen(false); onOpen(item); }} />}
        </li>)}
      </ul>
    </ui.DialogFrame>}
  </>;
  return { text, busy: busy !== null, run, view };
}

type Props = {
  locale: AppSettings["locale"];
  questions: ContestQuizQuestionRecord[];
  sharedCode: string;
  staticLanguages: readonly QuizSupportedLanguage[];
  disabled?: boolean;
  dirty?: boolean;
  dirtyConfirm: string;
  saveMany: SaveMany;
  /** Identifies the quiz, so its last report can be reopened later. */
  storageKey: string;
  onOpenQuestion(record: ContestQuizQuestionRecord): void;
  notify(title: string, description: string, error?: boolean): void;
  /** On the Static tab: mark only the Static stage reviewed, leaving Dynamic as it is. */
  staticOnly?: boolean;
};

/** Review action shared by the Static and Dynamic quiz tabs. */
export function QuizDynamicBulkReview({ locale, questions, sharedCode, staticLanguages, disabled, dirty, dirtyConfirm, saveMany,
  storageKey, onOpenQuestion, notify, staticOnly = false }: Props) {
  const byNumber = new Map(questions.map(record => [String(record.question_no), record]));
  const { text, busy, run, view } = useBulkReviewRunner({ locale, notify, scope: "quiz",
    // The Static tab keeps its own report, so it doesn't replace the Dynamic tab's.
    storageKey: staticOnly ? `${storageKey}#static` : storageKey,
    onOpen: row => {
      const record = row.questionNo === undefined ? undefined : byNumber.get(row.questionNo);
      if (record) onOpenQuestion(record);
    },
    // A question reviewed on both tabs since the run no longer needs attention.
    isResolved: row => {
      const record = row.questionNo === undefined ? undefined : byNumber.get(row.questionNo);
      return !record || (isContextQuestion(record) && !missingStaticReviewFields(record, staticLanguages).length)
        || (questionReviewStageIsVerified(record, "static")
        && (staticOnly || questionReviewStageIsVerified(record, "dynamic")));
    } });
  const copy = copyFor(locale);
  const questionLabel = copy.quizCompare.questionLabel;
  return <>
    <ui.Button variant="icon" color="neutral" icon={<Check size={17} />} title={text.button} aria-label={text.button}
      disabled={disabled || busy || !questions.length} onClick={() => {
        if (dirty && !window.confirm(dirtyConfirm)) return;
        void run(async () => {
          try {
            const plan = await reviewAllQuestions({ questions, sharedCode, saveMany, languages: staticLanguages, copy, staticOnly });
            return {
              staticCount: plan.staticCount,
              dynamicCount: plan.dynamicCount,
              skippedCount: plan.skipped.length,
              skipped: plan.skipped.map(({ record, reason }) => ({
                key: String(record.question_no),
                label: questionLabel.replace("{number}", String(record.question_no)),
                reason,
                questionNo: String(record.question_no),
              })),
            };
          } finally {
            // Reload the editor even after a partial failure, since some questions may already be saved.
            bumpRevision();
          }
        });
      }} />
    {view}
  </>;
}

/** Topic-page button that runs the quiz review-all on every competition quiz in the topic, one quiz at a time. */
export function TopicDynamicBulkReview({ locale, topicId, quizzes, disabled, loadQuestions, saveMany, onDone, onOpenQuestion, notify }: {
  locale: AppSettings["locale"];
  topicId: string;
  quizzes: QuizSummary[];
  disabled?: boolean;
  loadQuestions(manifestPath: string): Promise<QuizQuestionRecord[]>;
  saveMany(manifestPath: string, records: QuizQuestionRecord[]): Promise<QuizQuestionRecord[]>;
  onDone(): Promise<unknown> | void;
  onOpenQuestion(quiz: QuizSummary, record: ContestQuizQuestionRecord): void;
  notify(title: string, description: string, error?: boolean): void;
}) {
  const { text, busy, run, view } = useBulkReviewRunner({ locale, notify, scope: "topic", storageKey: `topic:${topicId}`,
    onOpen: row => {
      const quiz = quizzes.find(item => item.key === row.quizKey);
      if (quiz && row.questionNo !== undefined) onOpenQuestion(quiz, { question_no: row.questionNo } as unknown as ContestQuizQuestionRecord);
    } });
  const copy = copyFor(locale);
  const questionLabel = copy.quizCompare.questionLabel;
  const targets = quizzes.filter(quiz => quiz.type === "contest");
  return <>
    <ui.Button variant="icon" color="neutral" icon={<Check size={17} />} title={text.topicButton}
      aria-label={text.topicButton} disabled={disabled || busy || !targets.length}
      onClick={() => void run(async progress => {
        const total: Result & { skipped: SkippedRow[] } = { staticCount: 0, dynamicCount: 0, skippedCount: 0, skipped: [] };
        try {
          for (const [index, quiz] of targets.entries()) {
            progress(text.topicProgress.replace("{current}", String(index + 1))
              .replace("{total}", String(targets.length)).replace("{quiz}", quiz.title));
            try {
              const questions = await loadQuestions(quiz.manifestPath) as ContestQuizQuestionRecord[];
              const plan = await reviewAllQuestions({ questions, sharedCode: quiz.sharedCode ?? "", copy,
                languages: quiz.supportedLanguages ?? ["en", "vi"],
                saveMany: records => saveMany(quiz.manifestPath, records) as Promise<ContestQuizQuestionRecord[]> });
              total.staticCount += plan.staticCount;
              total.dynamicCount += plan.dynamicCount;
              total.skippedCount += plan.skipped.length;
              total.skipped.push(...plan.skipped.map(item => ({
                key: `${quiz.key}:${item.record.question_no}`,
                label: `${quiz.title} · ${questionLabel.replace("{number}", String(item.record.question_no))}`,
                reason: item.reason,
                quizKey: quiz.key,
                questionNo: String(item.record.question_no),
              })));
            } catch (cause) {
              // One broken quiz should not stop the rest of the topic.
              total.skippedCount += 1;
              total.skipped.push({ key: quiz.key, label: quiz.title, reason: errorMessage(cause), quizKey: quiz.key });
            }
          }
        } finally {
          await onDone();
        }
        return total;
      })} />
    {view}
  </>;
}
