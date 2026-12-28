import { memo } from "react";
import type { DynamicQuestionAiJob, StaticQuestionAnswerResult, ContestQuizQuestionRecord } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import { ConversationTurn } from "../../../ai/components/ConversationTurn";
import { AiProviderFailureNotice, AiProviderInUse, QuestionAiProcessingTime } from "../../../ai/components/QuestionAiConversation";
import { conversationProcessingTime } from "../../../ai/domain/conversation-processing-time";
import { applyAiAnswer } from "../../../quiz-editor/domain/apply-ai-answer";
import { NothingToApply, RejectedProposal } from "../../../ai/components/RejectedProposal";
import { previewRejectedProposal } from "../../../ai/domain/rejected-proposal";
import { questionService } from "../../../quiz-editor/components/question-service";
import { isContextQuestion } from "../../domain/shared-context";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";

/** Says why extracted images were not saved into the question by themselves. */
export function ImagesKeptAsDraft({ locale, reason }: { locale: "en" | "vi"; reason: NonNullable<DynamicQuestionAiJob["draftReason"]> }) {
  const copy = (locale === "vi" ? vi : en).quizCompare;
  return <ui.Banner tone="warning">{copy.aiImagesDraft.replace("{reason}", copy.aiImagesDraftReasons[reason])}</ui.Banner>;
}

// Memoized: rebuilding every turn (clone, apply, preview, JSON) on each keystroke made the chat input lag.
export const StaticQuestionAiTurns = memo(function StaticQuestionAiTurns({ locale, jobs, manifestPath, supportedLanguages, current, busy, onApplyRejected, onRetry }: {
  locale: "en" | "vi";
  jobs: DynamicQuestionAiJob[];
  manifestPath: string;
  supportedLanguages: Array<"en" | "vi">;
  /** The question as it is now, with the open draft. */
  current: ContestQuizQuestionRecord;
  busy: boolean;
  onApplyRejected(job: DynamicQuestionAiJob, proposed: ContestQuizQuestionRecord): void;
  onRetry(job: DynamicQuestionAiJob): void;
}) {
  const copy = (locale === "vi" ? vi : en).quizCompare;
  return <>
    {jobs.map((job, index) => {
      const result = job.result as StaticQuestionAnswerResult | undefined;
      const refused = job.status === "completed" || job.status === "failed" ? previewRejectedProposal(job, current) : undefined;
      const response = result?.aiResponse || (!result && job.rejected?.reasons.join("\n\n")) || (result?.tableRevision
        ? Object.keys(result.tableRevision).length ? copy.aiTableDraftReady : copy.aiTableNoChanges
        : result?.latexRevision
          ? result.latexRevision.length ? copy.aiLatexDraftReady : copy.aiLatexNoChanges
          : result?.explanation?.[locale]);
      const pending = ["queued", "running", "paused"].includes(job.status);
      const durationMs = conversationProcessingTime(job.startedAt, job.finishedAt);
      let proposed: ContestQuizQuestionRecord | null = null;
      let proposalError: string | undefined;
      const noChanges = (result?.tableRevision && !Object.keys(result.tableRevision).length) || result?.latexRevision?.length === 0;
      if (result && job.status === "completed" && !noChanges) {
        try { proposed = applyAiAnswer(structuredClone(job.input.question) as ContestQuizQuestionRecord, result); }
        catch (cause) { proposalError = cause instanceof Error ? cause.message : String(cause); }
      }
      return <ConversationTurn key={job.id} request={<>
          {Array.isArray(job.input.context.attachedImages) && <div className="question-ai-attachments">{job.input.context.attachedImages.filter((value): value is string => typeof value === "string" && value.startsWith("data:image/")).map((source, index) => <ui.Image key={index} src={source} alt={copy.aiRequestComment} />)}</div>}
          <p>{job.input.instructions || [job.input.solveQuestion && copy.aiSolveQuestion, job.input.updateText && copy.aiUpdateText, job.input.fixImages && copy.aiFixImages].filter(Boolean).join(" · ") || copy.aiRequestNoComment}</p>
          <time>{new Date(job.createdAt).toLocaleTimeString(locale === "vi" ? "vi-VN" : "en-US", { hour: "2-digit", minute: "2-digit" })}</time>
        </>}>
        {pending ? <div className="question-ai-progress" role="status" aria-live="polite">
          <span className="mini-spinner" aria-hidden="true" />
          <span>{job.status === "queued" ? copy.aiConversationQueued
            : job.status === "paused" ? copy.aiConversationPaused : copy.aiConversationRunning}</span>
          {job.status === "running" && <QuestionAiProcessingTime startedAt={job.startedAt} running inline />}
          {job.status === "running" && <AiProviderInUse locale={locale} providers={job.aiProviders} />}
        </div> : job.status === "cancelled" ? <p role="status">{copy.aiConversationStopped}</p>
          : job.error ? <AiProviderFailureNotice locale={locale} message={job.error} /> : <p>{response || copy.aiResponseReceived}</p>}
        {job.autoSaved && <p role="status">{copy.aiImagesSaved}. {copy.aiImagesSavedDescription}</p>}
        {job.draftReason && job.draftStatus === "pending" && <ImagesKeptAsDraft locale={locale} reason={job.draftReason} />}
        {refused && <RejectedProposal locale={locale} reasons={job.rejected!.reasons} changes={refused} manifestPath={manifestPath} disabled={busy}
          onApply={proposed => onApplyRejected(job, proposed)} />}
        {job.status === "failed" && !job.rejected && index === jobs.length - 1 && <NothingToApply locale={locale} disabled={busy} onRetry={() => onRetry(job)} />}
        {!pending && durationMs !== undefined && <div className="question-ai-reply-footer">
          <QuestionAiProcessingTime durationMs={durationMs} />
        </div>}
        {proposed && <details><summary>{copy.aiConversationProposal}</summary>
          <ui.QuestionReviewPreview hideAnswer={isContextQuestion(proposed)} question={questionService.loadStatic(proposed).question} manifestPath={manifestPath} supportedLanguages={supportedLanguages} locale={locale} />
        </details>}
        {proposalError && <ui.ErrorFrame message={proposalError} detailsLabel={copy.aiErrorDetails} />}
        {result && <details><summary>{copy.aiResponseJson}</summary><pre>{JSON.stringify(result, null, 2)}</pre></details>}
      </ConversationTurn>;
    })}
  </>;
});
