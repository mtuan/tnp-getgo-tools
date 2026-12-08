import { useEffect, useMemo, useState } from "react";
import { ExternalLink, FilePlus2, FolderOpen } from "lucide-react";
import type { AppSettings } from "../../../../shared/domain/models";
import type { PdfSourceBundleSectionSummary, PdfSourceBundleSummary } from "../../domain/pdf-source-bundle";
import * as ui from "../../../../shared/ui";
import type { DataColumn } from "../../../../shared/ui/DataTable";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";

const sectionQuizId = (year: string, sectionId: string) =>
  `quiz-${year || "imported"}-${sectionId}-en`.toLowerCase().replace(/[^a-z0-9_-]/g, "-");

export function QuizSourceBundleTab({ locale, manifestPath, year, round, onRouteChange, toast }: {
  locale: AppSettings["locale"];
  manifestPath: string;
  year: string;
  round: string;
  onRouteChange(route: string): void;
  toast: { show(input: Record<string, unknown>): void };
}) {
  const text = (locale === "vi" ? vi : en).pdfSourceBundle;
  const [bundle, setBundle] = useState<PdfSourceBundleSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [queueing, setQueueing] = useState<string | null>(null);
  const [queuedJobs, setQueuedJobs] = useState<Record<string, string>>({});
  useEffect(() => {
    let active = true;
    setError(null);
    Promise.all([window.getgo.loadQuizSourceBundle(manifestPath), window.getgo.getDynamicQuestionAiJobs()]).then(([result, jobs]) => {
      if (!active) return;
      setBundle(result);
      const matching = Object.fromEntries(result.sections.flatMap(section => {
        const route = `/v2/topics/content-v3/${section.targetTopicId ?? section.suggestedTopicId}/quizzes/${sectionQuizId(year, section.id)}`;
        const job = [...jobs.jobs].reverse().find(item => item.operation === "pdf-create" && item.input.route === route);
        return job ? [[section.id, job.id]] : [];
      }));
      setQueuedJobs(matching);
    }, reason => {
      if (active) setError(reason instanceof Error ? reason.message : text.failed);
    });
    return () => { active = false; };
  }, [manifestPath, text.failed, year]);

  const createSection = async (section: PdfSourceBundleSectionSummary) => {
    if (!bundle || queueing || queuedJobs[section.id]) return;
    setQueueing(section.id);
    const quizId = sectionQuizId(year, section.id);
    try {
      const targetTopicId = section.targetTopicId
        ?? (await window.getgo.ensureQuizSourceBundleTopic(manifestPath, section.id)).topicId;
      const job = await window.getgo.startDynamicQuestionAiJob({
        operation: "pdf-create",
        route: `/v2/topics/content-v3/${targetTopicId}/quizzes/${quizId}`,
        question: { question_no: "" },
        context: {
          sourcePdfPath: bundle.sourcePdfPath, quizId, title: `${year} · ${section.label}`,
          sourcePages: section.pages, sourceBundleSha256: bundle.sourceSha256,
          description: "", year, grade: section.grades.join("–"), round,
          supportedLanguages: ["en", "vi"],
        },
        instructions: "",
      });
      setBundle(current => current ? { ...current, sections: current.sections.map(item =>
        item.id === section.id ? { ...item, targetTopicId } : item) } : current);
      setQueuedJobs(current => ({ ...current, [section.id]: job.id }));
      toast.show({ title: text.queued, description: text.queuedDescription, variant: "success",
        action: { label: text.job, onSelect: () => onRouteChange(`/v2/jobs/${encodeURIComponent(job.id)}`) } });
    } catch (reason) {
      toast.show({ title: text.createFailed, description: reason instanceof Error ? reason.message : text.createFailed, variant: "error" });
    } finally { setQueueing(null); }
  };

  const columns = useMemo<DataColumn<PdfSourceBundleSectionSummary>[]>(() => [
    { key: "section", title: text.section, width: 170, render: row => <strong>{row.label}</strong> },
    { key: "pages", title: text.pages, width: 100, render: row => row.pages.length ? `${row.pages[0]}–${row.pages.at(-1)}` : "—" },
    { key: "questions", title: text.questions, width: 110, render: row => row.questionCount },
    { key: "destination", title: text.destination, width: 290, render: row => row.targetTopicId ?? row.suggestedTopicId },
    { key: "status", title: text.status, width: 180, render: row => <ui.StatusBadge tone={row.current ? "primary" : row.linkedQuizId || queuedJobs[row.id] ? "success" : "warning"}>{row.current ? text.current : row.linkedQuizId ? text.linked : queuedJobs[row.id] ? text.queuedStatus : row.targetTopicId ? text.missing : text.topicRequired}</ui.StatusBadge> },
    { key: "actions", title: text.actions, width: 230, role: "actions", render: row => row.linkedQuizRoute
      ? <ui.Button variant="secondary" icon={<ExternalLink />} onClick={event => { event.stopPropagation(); onRouteChange(row.linkedQuizRoute!); }}>{text.open}</ui.Button>
      : queuedJobs[row.id]
        ? <ui.Button variant="secondary" icon={<ExternalLink />} onClick={event => { event.stopPropagation(); onRouteChange(`/v2/jobs/${encodeURIComponent(queuedJobs[row.id])}`); }}>{text.job}</ui.Button>
        : <ui.Button variant="solid" icon={<FilePlus2 />} loading={queueing === row.id} disabled={Boolean(queueing)} onClick={event => { event.stopPropagation(); void createSection(row); }}>{row.targetTopicId ? text.create : text.createTopic}</ui.Button> },
  ], [onRouteChange, queuedJobs, queueing, text]);

  if (error) return <ui.ErrorFrame message={`${text.failed} ${error}`} />;
  if (!bundle) return <ui.PageLoading label={text.loading} />;
  return <ui.Panel title={text.title} description={`${text.description} ${text.summary.replace("{pages}", String(bundle.pageCount)).replace("{sections}", String(bundle.sections.length))}`}
    meta={<ui.Button variant="secondary" icon={<FolderOpen />} onClick={event => { event.stopPropagation(); void window.getgo.openQuizSourcePdf(manifestPath); }}>{text.pdf}</ui.Button>}>
    <ui.DataTable embedded horizontalScroll stickyActions={false} ariaLabel={text.title} rows={bundle.sections} columns={columns} rowKey={row => row.id} />
  </ui.Panel>;
}
