import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import type { DynamicQuestionAiJob } from "../../../shared/domain/models";
import { relativeTime } from "../../../shared/domain/relative-time";
import * as ui from "../../../shared/ui";
import { JobStatusBadge } from "./JobStatusBadge";
import { aiCliProvidersLabel } from "../../../shared/domain/ai-cli-provider";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

function isActive(job: DynamicQuestionAiJob): boolean {
  return job.status === "queued" || job.status === "running" || job.status === "paused";
}

function compareJobs(a: DynamicQuestionAiJob, b: DynamicQuestionAiJob): number {
  const aActive = isActive(a);
  const bActive = isActive(b);
  if (aActive || bActive) return Number(bActive) - Number(aActive);
  const finishOrder = (Date.parse(b.finishedAt ?? "") || 0) - (Date.parse(a.finishedAt ?? "") || 0);
  return finishOrder || b.createdAt.localeCompare(a.createdAt);
}

export function QuizAiJobs({ route, locale, stage, onNavigate }: { route: string; locale: "en" | "vi"; stage?: "static" | "dynamic"; onNavigate(route: string): void }) {
  const quiz = route.match(/^(\/v2\/topics\/content(?:-v3)?\/.+?\/quizzes\/[^/?]+)/)?.[1];
  const [jobs, setJobs] = useState<DynamicQuestionAiJob[]>([]);
  useEffect(() => {
    setJobs([]);
    if (!quiz) return;
    let active = true;
    const load = () => void window.getgo.getDynamicQuestionAiJobs().then(value => {
      if (active) setJobs(value.jobs.filter(job => job.input.route.startsWith(`${quiz}/`)
        && (!stage || (job.input.route.endsWith("/dynamic") ? "dynamic" : "static") === stage)
        ).sort(compareJobs));
    }).catch(() => undefined);
    load(); const timer = window.setInterval(load, 1000);
    return () => { active = false; window.clearInterval(timer); };
  }, [quiz, stage]);
  if (!quiz) return null;
  const title = locale === "vi" ? "Tác vụ AI" : "AI Jobs";
  const activeCount = jobs.filter(isActive).length;
  const triggerLabel = activeCount > 0 ? `${title} (${activeCount})` : title;
  return <ui.Popover label={title} width={360} trigger={props => <ui.Button {...props} variant="icon" color="neutral"
    className="quiz-ai-jobs-trigger" icon={<Sparkles size={17} />} title={triggerLabel} aria-label={triggerLabel}>
    {activeCount > 0 ? <span className="quiz-ai-jobs-badge" aria-hidden="true">{activeCount}</span> : undefined}
  </ui.Button>}>
    {({ close }) => <div className="quiz-ai-jobs-menu"><div className="quiz-ai-jobs-list">
      {jobs.map(job => {
        const finishedAt = job.status === "completed" && job.finishedAt && Number.isFinite(Date.parse(job.finishedAt))
          ? job.finishedAt : undefined;
        return <ui.Button key={job.id} variant="outline" color="neutral" onClick={() => {
          close();
          const tab = quiz.includes("/content-v3/") ? job.input.route.endsWith("/dynamic") ? "dynamic" : "static" : "review";
          onNavigate(`${quiz}?tab=${tab}&question=${encodeURIComponent(String(job.input.question.question_no))}`);
        }}>
          <span>{(locale === "vi" ? vi : en).quizCompare.questionLabel.replace("{number}", String(job.input.question.question_no))}</span>
          <span className="quiz-ai-job-status">
            {job.aiProviders?.length ? <small className="quiz-ai-job-provider">{aiCliProvidersLabel(job.aiProviders)}</small> : null}
            {finishedAt && <time dateTime={finishedAt} title={new Date(finishedAt).toLocaleString(locale)}>
              {relativeTime(finishedAt, locale, "narrow")}
            </time>}
            <JobStatusBadge locale={locale} status={job.status} />
          </span>
        </ui.Button>;
      })}
      {!jobs.length && <ui.EmptyState scope="section" title={(locale === "vi" ? vi : en).quizCompare.aiQuizJobsEmpty} />}
    </div></div>}
  </ui.Popover>;
}
