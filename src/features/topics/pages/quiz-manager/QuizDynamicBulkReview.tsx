import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Check, ExternalLink } from "lucide-react";
import type { AppSettings, ContestQuizQuestionRecord, QuizQuestionRecord, QuizSummary, QuizSupportedLanguage } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import { formatAuthoringChoice, questionService } from "../../../quiz-editor/components/question-service";
import { questionContentDifferences } from "../../../quiz-editor/domain/question-comparison";
import { questionReviewStageIsVerified, withQuestionStatus } from "../../../quiz-editor/domain/question-status";
import { resetDynamicReviewDraft } from "../../../v2/pages/dynamic-review-draft";
import { missingStaticReviewFields, staticReviewAnswerIssues } from "../../domain/static-review-missing-content";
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
type SkippedRow = { key: string; label: string; reason: string; open(): void };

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

async function planBulkReview(questions: ContestQuizQuestionRecord[], sharedCode: string, languages: readonly QuizSupportedLanguage[], copy: Copy): Promise<Plan> {
  const text = copy.dynamicBulkReview;
  const labels = copy.quizSearchReplace.fields;
  const plan: Plan = { reviewed: [], skipped: [], staticCount: 0, dynamicCount: 0 };
  await Promise.all(questions.map(async record => {
    const staticReviewed = questionReviewStageIsVerified(record, "static");
    const dynamicReviewed = questionReviewStageIsVerified(record, "dynamic");
    const missing = missingStaticReviewFields(record, languages).map(field => labels[field]);
    const { invalidAnswer, emptyChoices } = staticReviewAnswerIssues(record);
    if (invalidAnswer) missing.push(labels.answer);
    missing.push(...emptyChoices.map(key => labels.choice.replace("{key}", key)));
    if (missing.length) {
      plan.skipped.push({ record, reason: text.missingFields.replace("{fields}", missing.join(", ")) });
      if (staticReviewed || dynamicReviewed) plan.reviewed.push(withReviewStages(record, false, false));
      return;
    }
    const markStaticOnly = (dynamic = dynamicReviewed) => {
      if (staticReviewed && dynamic === dynamicReviewed) return;
      plan.reviewed.push(withReviewStages(record, true, dynamic));
      if (!staticReviewed) plan.staticCount += 1;
    };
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

async function reviewAllQuestions({ questions, sharedCode, saveMany, languages, copy }: {
  questions: ContestQuizQuestionRecord[];
  sharedCode: string;
  saveMany: SaveMany;
  languages: readonly QuizSupportedLanguage[];
  copy: Copy;
}): Promise<Plan> {
  const plan = await planBulkReview(questions, sharedCode, languages, copy);
  if (plan.reviewed.length) await saveMany(plan.reviewed);
  return plan;
}

function useBulkReviewRunner(locale: AppSettings["locale"], notify: Props["notify"], scope: "quiz" | "topic") {
  const text = copyFor(locale).dynamicBulkReview;
  const [busy, setBusy] = useState<string | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const clearReport = () => setReport(null);
  const run = async (work: (progress: (label: string) => void) => Promise<Report>) => {
    if (!window.confirm(scope === "topic" ? text.topicConfirm : text.confirm)) return;
    setBusy("");
    try {
      const result = await work(setBusy);
      notify(text.doneTitle, text.doneDescription
        .replace("{static}", String(result.staticCount))
        .replace("{dynamic}", String(result.dynamicCount))
        .replace("{skipped}", String(result.skippedCount)));
      setReport(result.skipped.length ? result : null);
    } catch (cause) {
      notify(text.failed, errorMessage(cause), true);
    } finally {
      setBusy(null);
    }
  };
  const view = <>
    <ui.ProcessingOverlay open={busy !== null} title={text.processing} description={busy || undefined} showElapsed />
    {busy === null && report && <ui.DialogFrame presentation="modal"
      title={text.skippedTitle}
      description={text.skippedDescription.replace("{count}", String(report.skippedCount))}
      busy={false} error={null} onClose={clearReport} onSubmit={clearReport}
      footer={<ui.Button variant="solid" type="submit">{text.ok}</ui.Button>}>
      <ul className="quiz-bulk-review-skipped">
        {report.skipped.map(item => <li key={item.key}>
          <div>
            <strong>{item.label}</strong>
            <span>{item.reason}</span>
          </div>
          <ui.Button variant="icon" color="neutral" icon={<ExternalLink size={16} />}
            title={text.openQuestion} aria-label={text.openQuestion}
            onClick={() => { clearReport(); item.open(); }} />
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
  onOpenQuestion(record: ContestQuizQuestionRecord): void;
  notify(title: string, description: string, error?: boolean): void;
};

/** Review action shared by the Static and Dynamic quiz tabs. */
export function QuizDynamicBulkReview({ locale, questions, sharedCode, staticLanguages, disabled, dirty, dirtyConfirm, saveMany,
  onOpenQuestion, notify }: Props) {
  const { text, busy, run, view } = useBulkReviewRunner(locale, notify, "quiz");
  const copy = copyFor(locale);
  const questionLabel = copy.quizCompare.questionLabel;
  return <>
    <ui.Button variant="icon" color="neutral" icon={<Check size={17} />} title={text.button} aria-label={text.button}
      disabled={disabled || busy || !questions.length} onClick={() => {
        if (dirty && !window.confirm(dirtyConfirm)) return;
        void run(async () => {
          try {
            const plan = await reviewAllQuestions({ questions, sharedCode, saveMany, languages: staticLanguages, copy });
            return {
              staticCount: plan.staticCount,
              dynamicCount: plan.dynamicCount,
              skippedCount: plan.skipped.length,
              skipped: plan.skipped.map(({ record, reason }) => ({
                key: String(record.question_no),
                label: questionLabel.replace("{number}", String(record.question_no)),
                reason,
                open: () => onOpenQuestion(record),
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
export function TopicDynamicBulkReview({ locale, quizzes, disabled, loadQuestions, saveMany, onDone, onOpenQuestion, notify }: {
  locale: AppSettings["locale"];
  quizzes: QuizSummary[];
  disabled?: boolean;
  loadQuestions(manifestPath: string): Promise<QuizQuestionRecord[]>;
  saveMany(manifestPath: string, records: QuizQuestionRecord[]): Promise<QuizQuestionRecord[]>;
  onDone(): Promise<unknown> | void;
  onOpenQuestion(quiz: QuizSummary, record: ContestQuizQuestionRecord): void;
  notify(title: string, description: string, error?: boolean): void;
}) {
  const { text, busy, run, view } = useBulkReviewRunner(locale, notify, "topic");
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
                open: () => onOpenQuestion(quiz, item.record),
              })));
            } catch (cause) {
              // One broken quiz should not stop the rest of the topic.
              total.skippedCount += 1;
              total.skipped.push({ key: quiz.key, label: quiz.title, reason: errorMessage(cause), open: () => undefined });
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
