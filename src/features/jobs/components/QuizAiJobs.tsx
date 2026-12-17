import { useEffect, useRef, useState } from "react";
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

const isQuizRepair = (job: DynamicQuestionAiJob) =>
  job.operation === "pdf-reextract-images" || job.operation === "pdf-reimport";

export function QuizAiJobs({ route, topicId, locale, stage, onNavigate, canRefresh, onRepairCompleted }: { route: string; topicId: string; locale: "en" | "vi"; stage?: "static" | "dynamic"; onNavigate(route: string): void; canRefresh?(): boolean; onRepairCompleted?(canApply: () => boolean): Promise<boolean> }) {
  const quiz = route.match(/^(\/v2\/topics\/content(?:-v3)?\/.+?\/quizzes\/[^/?]+)/)?.[1];
  // Stored V3 jobs may identify the topic by ID, while the page uses its folder path.
  const indexedQuiz = quiz?.replace(/^(\/v2\/topics\/content-v3\/).+?(\/quizzes\/)/,
    (_, base, suffix) => `${base}${encodeURIComponent(topicId)}${suffix}`);
  const refresh = useRef({ canRefresh, onRepairCompleted });
  refresh.current = { canRefresh, onRepairCompleted };
  const [jobs, setJobs] = useState<DynamicQuestionAiJob[]>([]);
  useEffect(() => {
    setJobs([]);
    if (!quiz) return;
    let active = true;
    let loading = false;
    const mountedAt = Date.now();
    const refreshed = new Set<string>();
    const load = async () => {
      if (loading) return;
      loading = true;
      try {
        const value = await window.getgo.getDynamicQuestionAiJobs();
        if (!active) return;
        const matching = value.jobs.filter(job => isQuizRepair(job)
          ? job.input.route === quiz || job.input.route === indexedQuiz
          : job.input.route.startsWith(`${quiz}/`)
            || (indexedQuiz && job.input.route.startsWith(`${indexedQuiz}/`))
        ).sort(compareJobs);
        setJobs(matching);
        const completed = matching.filter(job => isQuizRepair(job) && job.status === "completed"
          && Date.parse(job.finishedAt ?? "") >= mountedAt && !refreshed.has(job.id));
        const canApply = () => active && (refresh.current.canRefresh?.() ?? true);
        if (completed.length && canApply() && await refresh.current.onRepairCompleted?.(canApply))
          for (const job of completed) refreshed.add(job.id);
      } catch (error) {
        console.warn("Unable to refresh quiz jobs or repaired questions", error);
      } finally {
        loading = false;
      }
    };
    load(); const timer = window.setInterval(load, 1000);
    return () => { active = false; window.clearInterval(timer); };
  }, [quiz, indexedQuiz]);
  if (!quiz) return null;
  const title = locale === "vi" ? "Tác vụ AI" : "AI Jobs";
  const visibleJobs = jobs.filter(job => isQuizRepair(job) || !stage
    || (job.input.route.endsWith("/dynamic") ? "dynamic" : "static") === stage);
  const activeCount = visibleJobs.filter(isActive).length;
  const triggerLabel = activeCount > 0 ? `${title} (${activeCount})` : title;
  return <ui.Popover label={title} width={480} trigger={props => <ui.Button {...props} variant="icon" color="neutral"
    className="quiz-ai-jobs-trigger" icon={<Sparkles size={17} />} title={triggerLabel} aria-label={triggerLabel}>
    {activeCount > 0 ? <span className="quiz-ai-jobs-badge" aria-hidden="true">{activeCount}</span> : undefined}
  </ui.Button>}>
    {({ close }) => <div className="quiz-ai-jobs-menu"><div className="quiz-ai-jobs-list">
      {visibleJobs.map(job => {
        const finishedAt = job.status === "completed" && job.finishedAt && Number.isFinite(Date.parse(job.finishedAt))
          ? job.finishedAt : undefined;
        return <ui.Button key={job.id} variant="outline" color="neutral" onClick={() => {
          close();
          if (isQuizRepair(job)) {
            if (job.resultRoute) onNavigate(job.resultRoute);
            return;
          }
          const tab = quiz.includes("/content-v3/") ? job.input.route.endsWith("/dynamic") ? "dynamic" : "static" : "review";
          onNavigate(`${quiz}?tab=${tab}&question=${encodeURIComponent(String(job.input.question.question_no))}`);
        }}>
          <span>{isQuizRepair(job)
          ? (locale === "vi" ? vi : en).quizNormalize[job.operation === "pdf-reimport" ? "reimport" : job.input.context.artworkMode === "remap" ? "remap" : "artworkAction"]
          : (locale === "vi" ? vi : en).quizCompare.questionLabel.replace("{number}", String(job.input.question.question_no))}</span>
          <span className="quiz-ai-job-status">
            {job.aiProviders?.length ? <small className="quiz-ai-job-provider">{aiCliProvidersLabel(job.aiProviders)}</small> : null}
            {finishedAt && <time dateTime={finishedAt} title={new Date(finishedAt).toLocaleString(locale)}>
              {relativeTime(finishedAt, locale, "narrow")}
            </time>}
            <JobStatusBadge locale={locale} status={job.status} completed={job.steps?.filter(step => step.status === "completed" || step.status === "skipped").length} total={job.steps?.length} />
          </span>
        </ui.Button>;
      })}
      {!visibleJobs.length && <ui.EmptyState scope="section" title={(locale === "vi" ? vi : en).quizCompare.aiQuizJobsEmpty} />}
    </div></div>}
  </ui.Popover>;
}
