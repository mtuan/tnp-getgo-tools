import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import type { DynamicQuestionAiJob } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import { JobStatusBadge } from "./JobStatusBadge";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

export function QuizAiJobs({ route, locale, onNavigate }: { route: string; locale: "en" | "vi"; onNavigate(route: string): void }) {
  const quiz = route.match(/^(\/v2\/topics\/content(?:-v3)?\/[^/?]+\/quizzes\/[^/?]+)/)?.[1];
  const [jobs, setJobs] = useState<DynamicQuestionAiJob[]>([]);
  useEffect(() => {
    if (!quiz) return;
    let active = true;
    const load = () => void window.getgo.getDynamicQuestionAiJobs().then(value => {
      if (active) setJobs(value.jobs.filter(job => job.input.route.startsWith(`${quiz}/`)
        && !["saved", "discarded"].includes(job.draftStatus ?? "")));
    }).catch(() => undefined);
    load(); const timer = window.setInterval(load, 1000);
    return () => { active = false; window.clearInterval(timer); };
  }, [quiz]);
  if (!quiz) return null;
  const title = locale === "vi" ? "Tác vụ AI" : "AI Jobs";
  return <ui.Popover label={title} width={360} trigger={props => <ui.Button {...props} icon={<Sparkles size={16} />} title={title}>{title} · {jobs.filter(job => job.status === "running").length}</ui.Button>}>
    {({ close }) => <div className="quiz-ai-jobs-menu"><div className="quiz-ai-jobs-list">
      {jobs.map(job => <ui.Button key={job.id} variant="outline" color="neutral" onClick={() => {
        close();
        const tab = quiz.includes("/content-v3/") ? job.input.route.endsWith("/dynamic") ? "dynamic" : "static" : "review";
        onNavigate(`${quiz}?tab=${tab}&question=${encodeURIComponent(String(job.input.question.question_no))}`);
      }}><span>{(locale === "vi" ? vi : en).quizCompare.questionLabel.replace("{number}", String(job.input.question.question_no))}</span><JobStatusBadge locale={locale} status={job.status} /></ui.Button>)}
      {!jobs.length && <div className="jobs-notification-empty">{(locale === "vi" ? vi : en).quizCompare.aiQuizJobsEmpty}</div>}
    </div></div>}
  </ui.Popover>;
}
