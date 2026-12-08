import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCheck, ExternalLink, Eye, EyeOff, FolderTree, ListOrdered, Plus, RefreshCw, Rows3, ShieldCheck, Sparkles, X } from "lucide-react";
import type { BackgroundJob, MarketplaceStateUpdateResult, MarketplaceSyncJobItem, RepositoryViewData } from "../../../../shared/domain/models";
import { marketplaceTopicState, type MarketplaceTopicState } from "../../../../features/topics/domain/marketplace-topic-state";
import * as ui from "../../../../shared/ui";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import { MarketplaceSyncDrawer } from "../../components/MarketplaceSyncDrawer";
import { TopicFilterControls } from "./TopicFilterControls";
import { ManagerSearchInput } from "./ManagerSearchInput";
import { useAuth } from "../../../authentication/components/AuthContext";
import { MarketplaceAccessManager } from "../../components/MarketplaceAccessManager";
import { isActiveMarketplaceSyncJob } from "../../domain/marketplace-sync-job";
import { ContentV3FolderMigrationDialog } from "../../components/ContentV3FolderMigrationDialog";

type Context = Record<string, any> & { snapshot: RepositoryViewData };

async function loadFreshSyncContent(): Promise<RepositoryViewData["contentV2"]> {
  return (await window.getgo.loadContentV2SyncPreview()).content;
}

function applyMarketplaceStateUpdate(snapshot: RepositoryViewData, result: MarketplaceStateUpdateResult): RepositoryViewData {
  const records = new Map(result.records.map((record) => [record.id, record]));
  if (result.target === "topics") return { ...snapshot, contentV2: { ...snapshot.contentV2, topics: snapshot.contentV2.topics.map((topic) => {
    const record = records.get(topic.id);
    return record ? { ...topic, marketplace: record.marketplace, marketplaceLocalHash: record.marketplaceLocalHash } : topic;
  }) } };
  return {
    ...snapshot,
    quizzes: snapshot.quizzes.map((quiz) => {
      const record = quiz.contest === result.topicId ? records.get(quiz.id) : undefined;
      return record ? { ...quiz, marketplace: record.marketplace } : quiz;
    }),
    contentV2: { ...snapshot.contentV2, quizzes: snapshot.contentV2.quizzes.map((quiz) => {
      const record = quiz.topicId === result.topicId ? records.get(quiz.id) : undefined;
      return record ? { ...quiz, marketplace: record.marketplace } : quiz;
    }) },
  };
}

function useMarketplaceSync(locale: Context["locale"], toast: Context["toast"], onOpenJobs: () => void, onSettled: () => Promise<void>) {
  const copy = (locale === "vi" ? vi : en).marketplaceManager;
  const [job, setJob] = useState<BackgroundJob | null>(null);
  const activeJobId = useRef<string | null>(null);
  const load = useCallback(async () => {
    const next = (await window.getgo.getBackgroundJobs()).jobs.find(isActiveMarketplaceSyncJob) ?? null;
    if (next) activeJobId.current = next.id;
    else if (activeJobId.current) {
      activeJobId.current = null;
      await onSettled();
    }
    setJob(next);
  }, [onSettled]);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), job ? 500 : 2500);
    return () => window.clearInterval(timer);
  }, [job, load]);
  const start = async (items: MarketplaceSyncJobItem[]) => {
    try {
      const nextJob = (await window.getgo.syncContentV2Marketplace(items)).jobs.find(isActiveMarketplaceSyncJob) ?? null;
      activeJobId.current = nextJob?.id ?? null;
      setJob(nextJob);
      toast.show({
        title: copy.syncStarted,
        description: nextJob?.description ?? copy.syncStartedDescription,
        variant: "success",
        action: { label: copy.viewJob, onSelect: onOpenJobs },
      });
      return true;
    }
    catch (error) {
      toast.show({ title: copy.publishFailed, description: String(error), variant: "error" });
      return false;
    }
  };
  return { job, start, label: job ? copy.syncing.replace("{completed}", String(job.completed)).replace("{total}", String(job.total)) : copy.sync };
}

export function ManagerHeaderControls(context: Context) {
  const auth = useAuth();
  const { allLegacyQuizCount, buttonAction, headerStateControl, isContest, legacyQuizCount, locale, managerApi, migrateAllLegacyQuizzes, migrateLegacyQuizzes, onOpenJobs, onSnapshotChange, quizSearchQuery, runButtonAction, selectedContest, setContestDialog, setQuizDialog, setQuizSearchQuery, setTopicGrades, setTopicSearchQuery, setTopicsView, snapshot, toast, topicGradeOptions, topicGrades, topicMode, topicSearchQuery, topicsView } = context;
  const copy = (locale === "vi" ? vi : en).marketplaceManager;
  const bulkAiCopy = (locale === "vi" ? vi : en).quizBulkAi;
  const selectedTopic = isContest
    ? snapshot.contentV2.topics.find((topic) => topic.id === selectedContest?.id)
    : undefined;
  const hasTopicFilters = Boolean(
    topicSearchQuery.trim() ||
    topicGrades.length,
  );
  const clearTopicFilters = () => {
    setTopicSearchQuery("");
    setTopicGrades([]);
  };
  const refreshAfterSync = useCallback(async () => {
    const route = await window.getgo.loadContentV2Route();
    onSnapshotChange({ ...snapshot, loadedAt: route.loadedAt, contentV2: route.content });
  }, [onSnapshotChange, snapshot]);
  const sync = useMarketplaceSync(locale, toast, onOpenJobs, refreshAfterSync);
  const [syncPreviewOpen, setSyncPreviewOpen] = useState(false);
  const [loadingSyncPreview, setLoadingSyncPreview] = useState(false);
  const [syncPreviewError, setSyncPreviewError] = useState<string | null>(null);
  const [syncPreview, setSyncPreview] = useState<RepositoryViewData["contentV2"] | null>(null);
  const [startingSync, setStartingSync] = useState(false);
  const [accessManagerOpen, setAccessManagerOpen] = useState(false);
  const [accessManagerBusy, setAccessManagerBusy] = useState(false);
  const [accessManagerError, setAccessManagerError] = useState<string | null>(null);
  const [folderMigrationOpen, setFolderMigrationOpen] = useState(false);
  const openSyncPreview = async () => {
    setSyncPreview(null);
    setSyncPreviewError(null);
    setSyncPreviewOpen(true);
    setLoadingSyncPreview(true);
    try {
      const content = await loadFreshSyncContent();
      setSyncPreview(content);
      onSnapshotChange({ ...snapshot, loadedAt: new Date().toISOString(), contentV2: content });
      setSyncPreviewOpen(true);
    } catch (error) {
      setSyncPreviewError(error instanceof Error ? error.message : String(error));
      toast.show({ title: copy.publishFailed, description: String(error), variant: "error" });
    } finally {
      setLoadingSyncPreview(false);
    }
  };
  const batch = (state: MarketplaceTopicState) => {
    const records = (isContest ? snapshot.contentV2.quizzes.filter((item) => item.topicId === selectedContest?.id) : snapshot.contentV2.topics)
      .filter((item) => state === "listed"
        ? marketplaceTopicState(item.marketplace) === "unlisted"
        : marketplaceTopicState(item.marketplace) !== "unlisted");
    if (!records.length) return;
    const itemLabel = isContest
      ? locale === "vi" ? "bài học" : records.length === 1 ? "quiz" : "quizzes"
      : locale === "vi" ? "chủ đề" : records.length === 1 ? "topic" : "topics";
    const confirmation = (state === "listed" ? copy.listAllConfirm : copy.unlistAllConfirm)
      .replace("{count}", String(records.length))
      .replace("{items}", itemLabel);
    if (!window.confirm(confirmation)) return;
    return runButtonAction(`batch-market-${state}`, async () => {
    if (records.length) {
      const result = await managerApi.setContentV2MarketplaceState(isContest ? "quizzes" : "topics", records.map((item: { id: string }) => item.id), state, selectedContest?.id);
      onSnapshotChange(applyMarketplaceStateUpdate(snapshot, result));
    }
    toast.show({ title: copy.batchUpdated, description: copy.batchUpdatedDescription.replace("{count}", String(records.length)).replace("{state}", copy.states[state]) });
    });
  };
  const listAndReviewAll = () => {
    const topicId = selectedContest?.id;
    if (!topicId) return;
    const quizzes = snapshot.contentV2.quizzes.filter((quiz) => quiz.topicId === topicId);
    if (!quizzes.length) return;
    const itemLabel = locale === "vi" ? "bài học" : quizzes.length === 1 ? "quiz" : "quizzes";
    if (!window.confirm(copy.listAndReviewAllConfirm
      .replace("{count}", String(quizzes.length))
      .replace("{items}", itemLabel))) return;
    return runButtonAction("list-review-all", async () => {
    const quizzesToReview = quizzes.filter((quiz) => quiz.reviewedQuestionCount < quiz.questionCount);
    const quizzesToList = quizzes.filter((quiz) => marketplaceTopicState(quiz.marketplace) === "unlisted");
    await Promise.all(
      quizzesToReview.map((quiz) =>
        window.getgo.markAllContentV2QuizQuestionsReviewed(topicId, quiz.id),
      ),
    );
    if (quizzesToList.length)
      await managerApi.setContentV2MarketplaceState(
        "quizzes",
        quizzesToList.map((quiz) => quiz.id),
        "listed",
        topicId,
      );
    const loaded = await window.getgo.loadContentV2Route(topicId);
    onSnapshotChange({
      ...snapshot,
      repositoryPath: loaded.repositoryPath,
      loadedAt: loaded.loadedAt,
      contentV2: {
        ...loaded.content,
        topics: snapshot.contentV2.topics.map((topic) =>
          topic.id === topicId ? loaded.content.topics[0] ?? topic : topic,
        ),
        quizzes: [
          ...snapshot.contentV2.quizzes.filter((quiz) => quiz.topicId !== topicId),
          ...loaded.content.quizzes,
        ],
        questions: [
          ...snapshot.contentV2.questions.filter((question) => question.topicId !== topicId),
          ...loaded.content.questions,
        ],
      },
    });
    toast.show({
      title: copy.listAndReviewAllDone,
      description: copy.listAndReviewAllDescription
        .replace("{reviewed}", String(quizzesToReview.length))
        .replace("{listed}", String(quizzesToList.length)),
      variant: "success",
    });
    });
  };
  const syncTopic = () => {
    const topicId = selectedContest?.id;
    if (!topicId) return;
    if (!window.confirm(copy.syncTopicConfirm)) return;
    auth.requireAuth(() => void sync.start([{ kind: "topic", topicId }]));
  };
  const generateTopicWithAi = () => {
    const topicId = selectedContest?.id;
    if (!topicId) return;
    void runButtonAction("topic-ai-generate", async () => {
      const job = await managerApi.startTopicAiMigrationJob({
        topicId,
        title: selectedContest.title,
      });
      toast.show({
        title: bulkAiCopy.topicQueued,
        description: bulkAiCopy.topicQueuedDescription.replace("{count}", String(job.total)),
        variant: "success",
        action: { label: copy.viewJob, onSelect: onOpenJobs },
      });
    });
  };
  const generateAllTopicsWithAi = () => {
    const topics = snapshot.contentV2.topics.map((topic) => ({ topicId: topic.id, title: String(topic.title) }));
    if (!topics.length || !window.confirm(bulkAiCopy.allTopicsConfirm.replace("{count}", String(topics.length)))) return;
    void runButtonAction("all-topics-ai-generate", async () => {
      const job = await managerApi.startAllTopicsAiMigrationJob({ topics });
      toast.show({
        title: bulkAiCopy.allTopicsQueued,
        description: bulkAiCopy.allTopicsQueuedDescription.replace("{count}", String(job.total)),
        variant: "success",
        action: { label: copy.viewJob, onSelect: onOpenJobs },
      });
    });
  };
  const syncReviews = () => {
    const topicId = selectedContest?.id;
    if (!topicId) return;
    if (!window.confirm(copy.syncReviewsConfirm)) return;
    auth.requireAuth(() => runButtonAction("sync-reviews", async () => {
      const result = await window.getgo.syncMarketplaceTopicReviews(topicId);
      toast.show({
        title: copy.reviewsSyncComplete,
        description: copy.reviewsSyncCompleteDescription.replace("{count}", String(result.reviewCount)),
        variant: "success",
      });
    }));
  };
  const syncAllListedReviews = () => {
    if (!window.confirm(copy.syncAllReviewsConfirm)) return;
    auth.requireAuth(() => runButtonAction("sync-all-reviews", async () => {
      const result = await window.getgo.syncListedMarketplaceTopicReviews();
      const job = result.jobs.find((item) => item.name === "Sync marketplace reviews · All topics");
      toast.show({
        title: copy.reviewsSyncStarted,
        description: job?.description ?? copy.reviewsSyncStartedDescription,
        variant: "success",
        action: { label: copy.viewJob, onSelect: onOpenJobs },
      });
    }));
  };
  const applyAccessManagement = async () => {
    setAccessManagerBusy(true);
    setAccessManagerError(null);
    try {
      const result = await managerApi.applyContentV2MarketplaceAccess();
      onSnapshotChange({ ...snapshot, loadedAt: new Date().toISOString(), contentV2: result.content });
      setAccessManagerOpen(false);
      toast.show({
        title: copy.accessManager.saved,
        description: copy.accessManager.savedDescription
          .replace("{topics}", String(result.topicsUpdated))
          .replace("{quizzes}", String(result.quizzesUpdated)),
        variant: "success",
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setAccessManagerError(message);
      toast.show({ title: copy.accessManager.failed, description: message, variant: "error" });
    } finally {
      setAccessManagerBusy(false);
    }
  };
  if (!topicMode) return null;
  const createCopy = (locale === "vi" ? vi : en).pdfQuizCreate;
  const migrationCopy = (locale === "vi" ? vi : en).contentV3Migration;
  const filteredTopicIds = !isContest && hasTopicFilters
    ? (context.visibleContests as Array<{ id: string }>).map(topic => topic.id)
    : undefined;
  const migrateToV3 = (topicId?: string, topicIds?: string[]) => void runButtonAction("migrate-to-v3", async () => {
    await window.getgo.startDynamicQuestionAiJob({
      operation: "content-v3-migration",
      route: topicId ? `/v2/topics/content/${topicId}` : topicIds ? "/v2/topics/content?scope=filtered" : "/v2/topics/content",
      question: { question_no: "" },
      context: {
        title: topicId ? selectedContest?.title ?? topicId : topicIds ? migrationCopy.filtered : migrationCopy.all,
        ...(topicIds ? { topicIds } : {}),
      },
      instructions: "",
    });
    toast.show({ title: migrationCopy.queued });
  });
  const items: ui.ActionMenuItem[] = [
    ...(context.dataset === "v3" && !isContest ? [{ id: "migrate-v3-folders", label: (locale === "vi" ? vi : en).contentV3Folders.menu, icon: FolderTree, onSelect: () => setFolderMigrationOpen(true) }] : []),
    ...(context.version === "v2" ? [
      { id: "migrate-all-v3", label: filteredTopicIds ? migrationCopy.filtered : migrationCopy.all,
        icon: RefreshCw, disabled: filteredTopicIds?.length === 0,
        onSelect: () => migrateToV3(undefined, filteredTopicIds) },
      ...(selectedTopic ? [{ id: "migrate-topic-v3", label: migrationCopy.topic, icon: RefreshCw, onSelect: () => migrateToV3(selectedTopic.id) }] : []),
    ] : []),
    ...(selectedTopic?.src ? [{ id: "view-source", label: "View source", icon: ExternalLink, onSelect: () => void runButtonAction("view-source", () => window.getgo.openContentSource(selectedTopic.src!, selectedTopic.filePath)) }] : []),
    { id: "create", label: isContest ? "Create quiz" : "Create topic", icon: Plus, onSelect: () => isContest ? setQuizDialog("create") : setContestDialog("create") },
    ...(isContest ? [{ id: "generate-topic-ai", label: bulkAiCopy.topicAction, icon: Sparkles, onSelect: generateTopicWithAi }] : []),
    ...(!isContest ? [{ id: "generate-all-topics-ai", label: bulkAiCopy.allTopicsAction, icon: Sparkles, onSelect: generateAllTopicsWithAi }] : []),
    ...(!isContest && allLegacyQuizCount > 0 ? [{ id: "migrate-all", label: `Migrate all ${allLegacyQuizCount}`, icon: RefreshCw, onSelect: () => void migrateAllLegacyQuizzes() }] : []),
    ...(isContest && legacyQuizCount > 0 ? [{ id: "migrate", label: `Migrate ${legacyQuizCount}`, icon: RefreshCw, onSelect: () => void migrateLegacyQuizzes() }] : []),
    { id: "separator-create", type: "separator" },
    ...(!isContest ? [{ id: "manage-access", label: copy.accessManager.menu, icon: ShieldCheck, onSelect: () => { setAccessManagerError(null); setAccessManagerOpen(true); } }] : []),
    ...(isContest ? [{ id: "sync-topic", label: copy.syncTopic, icon: RefreshCw, disabled: Boolean(sync.job), onSelect: () => syncTopic() }] : []),
    ...(isContest ? [{ id: "sync-reviews", label: copy.syncReviews, icon: RefreshCw, onSelect: () => void syncReviews() }] : []),
    ...(!isContest ? [{ id: "sync-all-reviews", label: copy.syncAllReviews, icon: RefreshCw, onSelect: () => void syncAllListedReviews() }] : []),
    ...(!isContest ? [{ id: "sync", label: copy.syncAllTopics, icon: RefreshCw, disabled: Boolean(sync.job) || loadingSyncPreview, onSelect: () => void openSyncPreview() }] : []),
    { id: "separator-sync", type: "separator" },
    { id: "list-all", label: copy.listAll, icon: Eye, onSelect: () => void batch("listed") },
    ...(isContest ? [{ id: "list-review-all", label: copy.listAndReviewAll, icon: CheckCheck, onSelect: () => void listAndReviewAll() }] : []),
    ...((isContest || topicsView === "list") ? [{ id: "unlist-all", label: copy.unlistAll, icon: EyeOff, onSelect: () => void batch("unlisted") }] : []),
    ...(!isContest ? [{ id: "separator-view", type: "separator" as const }, { id: "view", label: topicsView === "tree" ? "Show list view" : "Show tree view", icon: topicsView === "tree" ? Rows3 : ListOrdered, onSelect: () => { const next = topicsView === "tree" ? "list" : "tree"; setTopicsView(next); try { localStorage.setItem("getgo-tools.topics-view", next); } catch { /* optional */ } } }] : []),
  ];
  return <>
    <ui.ControlGroup className="manager-topic-header-controls">
      <ManagerSearchInput
        key={isContest ? `topic:${selectedContest?.id ?? "unknown"}` : "topics"}
        value={isContest ? quizSearchQuery : topicSearchQuery}
        label={isContest ? "Search quizzes" : "Search topics"}
        placeholder={isContest ? "Search quizzes…" : "Search topics…"}
        onValueChange={isContest ? setQuizSearchQuery : setTopicSearchQuery}
      />
      {!isContest && <TopicFilterControls
        gradeOptions={topicGradeOptions}
        grades={topicGrades}
        gradeLabel={copy.filters.grades}
        allGradesLabel={copy.filters.allGrades}
        onGradesChange={setTopicGrades}
      />}
      {!isContest && hasTopicFilters && <ui.Button
        variant="secondary"
        icon={<X size={16} />}
        onClick={clearTopicFilters}
      >{copy.filters.clear}</ui.Button>}
    </ui.ControlGroup>
    {folderMigrationOpen && <ContentV3FolderMigrationDialog locale={locale} onClose={() => setFolderMigrationOpen(false)} onCompleted={async result => {
      const next = await window.getgo.loadContentV2Route(undefined, "v3");
      onSnapshotChange({ ...snapshot, loadedAt: next.loadedAt, contentV2: next.content });
      setFolderMigrationOpen(false);
      const migrationText = (locale === "vi" ? vi : en).contentV3Folders;
      toast.show({ title: migrationText.completed, description: migrationText.completedDescription.replace("{backup}", result.backupPath), variant: "success" });
    }} />}
    {headerStateControl}
    {context.dataset === "v3" && isContest && <ui.Button variant="solid" color="primary" icon={<Plus size={16} />}
      disabled={Boolean(buttonAction)} onClick={() => setQuizDialog("pdf-create")}>{createCopy.action}</ui.Button>}
    {(context.dataset !== "v3" || !isContest) && <ui.ActionMenu label="More" disabled={Boolean(buttonAction)} items={items} />}
    {syncPreviewOpen && <MarketplaceSyncDrawer
      topics={syncPreview?.topics ?? []}
      quizzes={syncPreview?.quizzes ?? []}
      locale={locale}
      loading={loadingSyncPreview}
      loadError={syncPreviewError}
      busy={startingSync}
      onClose={() => { setSyncPreviewOpen(false); setSyncPreview(null); setSyncPreviewError(null); }}
      onSync={async (items) => {
        setStartingSync(true);
        const started = await sync.start(items);
        setStartingSync(false);
        if (started) setSyncPreviewOpen(false);
      }}
    />}
    {accessManagerOpen && <MarketplaceAccessManager
      topics={snapshot.contentV2.topics}
      quizzes={snapshot.contentV2.quizzes}
      locale={locale}
      busy={accessManagerBusy}
      error={accessManagerError}
      onClose={() => { if (!accessManagerBusy) setAccessManagerOpen(false); }}
      onApply={applyAccessManagement}
    />}
  </>;
}
