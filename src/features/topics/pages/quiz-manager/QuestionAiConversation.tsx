import { useEffect, useRef, type ReactNode } from "react";
import type { DynamicQuestionAiJob, StaticQuestionAnswerResult, ContestQuizQuestionRecord } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import { applyAiAnswer } from "../../../quiz-editor/domain/apply-ai-answer";
import { questionService } from "../../../quiz-editor/components/question-service";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";

export function QuestionAiConversation({ locale, jobs, children, manifestPath, supportedLanguages }: {
  locale: "en" | "vi";
  jobs: DynamicQuestionAiJob[];
  children: ReactNode;
  manifestPath: string;
  supportedLanguages: Array<"en" | "vi">;
}) {
  const copy = (locale === "vi" ? vi : en).quizCompare;
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end", behavior: "smooth" }); }, [jobs.length, jobs.at(-1)?.status]);
  return <div className="question-ai-messages" role="log" aria-label={copy.aiResponsePayload}>
    {jobs.map(job => {
      const result = job.result as StaticQuestionAnswerResult | undefined;
      const response = result?.aiResponse || result?.explanation?.[locale];
      const pending = ["queued", "running", "paused"].includes(job.status);
      let proposed: ContestQuizQuestionRecord | null = null;
      let proposalError: string | undefined;
      if (result && job.status === "completed") {
        try { proposed = applyAiAnswer(structuredClone(job.input.question) as ContestQuizQuestionRecord, result); }
        catch (cause) { proposalError = cause instanceof Error ? cause.message : String(cause); }
      }
      return <section key={job.id} className="question-ai-turn">
        <div className="question-ai-user">
          {Array.isArray(job.input.context.attachedImages) && <div className="question-ai-attachments">{job.input.context.attachedImages.filter((value): value is string => typeof value === "string" && value.startsWith("data:image/")).map((source, index) => <ui.Image key={index} src={source} alt={copy.aiRequestComment} />)}</div>}
          <p>{job.input.instructions || [job.input.solveQuestion && copy.aiSolveQuestion, job.input.updateText && copy.aiUpdateText, job.input.fixImages && copy.aiFixImages].filter(Boolean).join(" · ") || copy.aiRequestNoComment}</p>
          <time>{new Date(job.createdAt).toLocaleTimeString(locale === "vi" ? "vi-VN" : "en-US", { hour: "2-digit", minute: "2-digit" })}</time>
        </div>
        <div className="question-ai-assistant">
        {pending ? <div className="question-ai-progress" role="status" aria-live="polite">
          <span className="mini-spinner" aria-hidden="true" />
          <span>{job.status === "queued" ? copy.aiConversationQueued : copy.aiConversationWorking}</span>
        </div> : job.status === "cancelled" ? <p role="status">{copy.aiConversationStopped}</p>
          : job.error ? <ui.ErrorFrame message={job.error} detailsLabel={copy.aiErrorDetails} /> : <p>{response || copy.aiResponseReceived}</p>}
        {proposed && <details><summary>{copy.aiConversationProposal}</summary>
          <ui.QuestionPreview question={questionService.loadStatic(proposed).question} manifestPath={manifestPath} supportedLanguages={supportedLanguages} locale={locale} density="compact" />
        </details>}
        {proposalError && <ui.ErrorFrame message={proposalError} detailsLabel={copy.aiErrorDetails} />}
        {result && <details><summary>{copy.aiResponseJson}</summary><pre>{JSON.stringify(result, null, 2)}</pre></details>}
        </div>
      </section>;
    })}
    {children}
    <div ref={end} />
  </div>;
}
