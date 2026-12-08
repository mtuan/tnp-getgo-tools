import { ArrowRight, Library, LockKeyhole } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { AppSettings, ContentV2RouteData } from "../../../shared/domain/models";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import * as ui from "../../../shared/ui";
import { MarketplaceAccessManager } from "../../topics/components/MarketplaceAccessManager";
import { cacheContentV2Route, cachedContentV2Overview } from "../../topics/domain/content-v2-route-cache";

export function V2TopicsPage({ locale, environment, onNavigate }: { locale: AppSettings["locale"]; environment: AppSettings["environment"]; onNavigate(route: string): void }) {
  const copy = (locale === "vi" ? vi : en).v2Dashboard;
  const workflow = (locale === "vi" ? vi : en).v2Workflow;
  const [data, setData] = useState<ContentV2RouteData | null>(() => cachedContentV2Overview(environment));
  const [error, setError] = useState<string | null>(null);
  const [accessOpen, setAccessOpen] = useState(false);
  const [accessBusy, setAccessBusy] = useState(false);
  const load = useCallback(async () => {
    setError(null);
    try {
      const next = await window.getgo.loadContentV2Route();
      cacheContentV2Route(environment, next);
      setData(next);
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  }, [environment]);
  useEffect(() => { void load(); }, [load]);
  if (!data && !error) return <ui.PageLoading label={locale === "vi" ? "Đang tải chủ đề" : "Loading topics"} />;
  const topics = data?.content.topics ?? [];
  const quizzes = data?.content.quizzes ?? [];
  const columns: ui.DataColumn<(typeof topics)[number]>[] = [
    { key: "topic", title: copy.topics, width: "40%", render: topic => <span><strong>{topic.title}</strong><small className="ui-table-secondary">{topic.id}</small></span> },
    { key: "quizzes", title: workflow.quizzes, width: 90, align: "center", render: topic => topic.quizCount },
    { key: "review", title: workflow.status, width: 140, render: topic => <ui.StatusBadge tone={topic.status === "reviewed" ? "success" : topic.status === "rejected" ? "danger" : "warning"}>{topic.status}</ui.StatusBadge> },
    { key: "access", title: copy.access, width: 130, render: topic => topic.marketplace?.pricing?.type ?? "free" },
    { key: "action", title: "", width: 130, align: "right", render: topic => <ui.Button icon={<ArrowRight />} onClick={() => onNavigate(`/v2/topics/content/${encodeURIComponent(topic.id)}`)}>{copy.manageTopics}</ui.Button> },
  ];
  const applyAccess = async () => {
    setAccessBusy(true); setError(null);
    try {
      const result = await window.getgo.applyContentV2MarketplaceAccess();
      setData(current => {
        if (!current) return current;
        const next = { ...current, content: result.content };
        cacheContentV2Route(environment, next);
        return next;
      });
      setAccessOpen(false);
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setAccessBusy(false); }
  };
  return <section className="v2-job-page v2-topics-page">
    <ui.PageHeader title={copy.topics} description={copy.topicsDescription} actions={<ui.ControlGroup>
      <ui.Button icon={<LockKeyhole />} onClick={() => setAccessOpen(true)}>{copy.manageAccess}</ui.Button>
      <ui.Button variant="solid" color="primary" icon={<Library />} onClick={() => onNavigate("/v2/topics/content")}>{copy.manageTopics}</ui.Button>
    </ui.ControlGroup>} />
    {error && <ui.ErrorFrame message={error} />}
    <ui.Panel title={copy.topics} description={copy.accessDescription}>
      <ui.DataTable embedded emptyScope="page" rows={topics} columns={columns} rowKey={topic => topic.id} ariaLabel={copy.topics} emptyText={locale === "vi" ? "Chưa có chủ đề" : "No topics yet"} />
    </ui.Panel>
    {accessOpen && <MarketplaceAccessManager topics={topics} quizzes={quizzes} locale={locale} busy={accessBusy} error={error} onClose={() => setAccessOpen(false)} onApply={applyAccess} />}
  </section>;
}
