import type { ContestSummary, QuizSummary, RepositoryViewData } from "../../../../shared/domain/models";
import { TreeDataTable, type TreeDataRow } from "../../../../shared/ui/TreeDataTable";
import type { DataColumn } from "../../../../shared/ui/DataTable";
import { StatusBadge, type StatusBadgeTone } from "../../../../shared/ui/StatusBadge";
import { marketplaceStateLabel } from "../../../../renderer/topic-status";
import { marketplaceSyncPlanStatus } from "../../domain/marketplace-sync-plan";
import { contentV2QuizReviewStatus, contentV2TopicReviewCounts } from "./shared";
import { TopicQuizTreeIdentity } from "../../components/TopicQuizTreeIdentity";
import { MarketplaceStateCell } from "../../components/MarketplaceStateCell";
import { MarketplacePreviewCell } from "../../components/MarketplacePreviewCell";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import { quizTypeLabel, topicTypeLabel } from "./contentTypeLabel";
import { MarketplaceAccessBadge } from "../../components/MarketplaceAccessBadge";
import { marketplaceContentAccess } from "../../domain/marketplace-content-access";
import { QuizTitleIndicators } from "../../components/QuizTitleIndicators";
import { aiGeneratedQuizKeys } from "../../domain/ai-generation-status";
import {
  orderByRecent,
  quizActivityKey,
  type TopicRecentActivity,
} from "../../domain/recent-activity";

type ContestWithQuizzes = ContestSummary & { quizzes: QuizSummary[] };
type TopicTreeContext = Record<string, any> & {
  snapshot: RepositoryViewData;
  visibleContests: ContestWithQuizzes[];
  treeTopicQuizzes: Record<string, QuizSummary[]>;
  recentActivity: TopicRecentActivity;
};

export function renderTopicTree(context: TopicTreeContext) {
  const {
isContest,
    loadTreeTopicQuizzes,
    locale,
    managerApi,
    openQuiz,
    recentActivity,
    setContestTab,
    setPage,
    snapshot,
    syncPlan,
    topicMode,
    topicsView,
    toast,
    treeTopicQuizzes,
    visibleContests
  } = context;
  const strings = locale === "vi" ? vi : en;
  const marketplaceCopy = strings.marketplaceManager;
  const showReviewStages = context.dataset === "v3" && Boolean(context.requestedFolder);
  const aiQuizKeys = aiGeneratedQuizKeys(snapshot.contentV2.questions);
  return (
    <>
          {!isContest && topicMode && (
            <div>
              {(() => {
              type TopicTreeRow =
                | {
                    kind: "topic";
                    contest: (typeof visibleContests)[number];
                    summary: NonNullable<
                      (typeof snapshot.contentV2.topics)[number]
                    >;
                  }
                | { kind: "quiz"; quiz: QuizSummary };
              const rowForTopic = (contest: (typeof visibleContests)[number]): TreeDataRow<TopicTreeRow> | undefined => {
                  const summary = snapshot.contentV2.topics.find(
                    (topic) => topic.id === contest.id,
                  );
                  if (!summary) return undefined;
                  const childTopics = visibleContests
                    .filter(candidate => snapshot.contentV2.topics.find(topic => topic.id === candidate.id)?.parentTopicId === contest.id)
                    .map(rowForTopic)
                    .filter((row): row is TreeDataRow<TopicTreeRow> => Boolean(row));
                  const quizRows = orderByRecent(
                    snapshot.quizzes.filter(quiz => quiz.contest === contest.id),
                    recentActivity.quizzes,
                    quiz => quizActivityKey(quiz.contest, quiz.id),
                  ).map(quiz => ({ row: { kind: "quiz" as const, quiz } }));
                  const hasChildren = childTopics.length > 0 || summary.quizCount > 0;
                  return {
                          row: { kind: "topic" as const, contest, summary },
                          hasChildren,
                          ...(topicsView === "tree" && (childTopics.length > 0 || treeTopicQuizzes[contest.id])
                            ? { children: [...childTopics, ...quizRows] }
                            : {}),
                  };
              };
              const visibleTopicIds = new Set(visibleContests.map(topic => topic.id));
              const rows: TreeDataRow<TopicTreeRow>[] = visibleContests
                .filter(contest => {
                  const parent = snapshot.contentV2.topics.find(topic => topic.id === contest.id)?.parentTopicId;
                  return !parent || !visibleTopicIds.has(parent);
                })
                .map(rowForTopic)
                .filter((row): row is TreeDataRow<TopicTreeRow> => Boolean(row));
              const stageCounts = (row: TopicTreeRow, stage: "static" | "dynamic") => {
                const topicId = row.kind === "topic" ? row.summary.id : row.quiz.contest;
                return snapshot.contentV2.quizzes.reduce((counts, quiz) => {
                  if (quiz.topicId !== topicId || (row.kind === "quiz" && quiz.id !== row.quiz.id)) return counts;
                  const reviewed = stage === "static" ? quiz.staticReviewedQuestionCount : quiz.dynamicReviewedQuestionCount;
                  counts.reviewed += Math.min(quiz.questionCount, reviewed ?? quiz.reviewedQuestionCount);
                  counts.total += quiz.questionCount;
                  return counts;
                }, { reviewed: 0, total: 0 });
              };
              const stageColumns: DataColumn<TopicTreeRow>[] = (["static", "dynamic"] as const).map(stage => {
                const title = stage === "static" ? strings.quizCompare.staticReviewColumn : strings.quizCompare.dynamicReviewColumn;
                return {
                  key: `${stage}-review`,
                  title,
                  width: 112,
                  align: "center",
                  render: row => {
                    const { reviewed, total } = stageCounts(row, stage);
                    return <StatusBadge tone={total > 0 && reviewed === total ? "success" : reviewed > 0 ? "warning" : "neutral"}
                      ariaLabel={`${title} · ${reviewed}/${total}`}>{reviewed}/{total}</StatusBadge>;
                  },
                  sortValue: row => {
                    const { reviewed, total } = stageCounts(row, stage);
                    return total ? reviewed / total : 0;
                  },
                };
              });
              const columns: DataColumn<TopicTreeRow>[] = [
                {
                  key: "identity",
                  title: "Topic / quiz",
                  width: showReviewStages ? "calc(100% - 820px)" : "calc(100% - 732px)",
                  render: () => null,
                  sortValue: (row) => row.kind === "topic" ? row.contest.title : row.quiz.title,
                },
                {
                  key: "type",
                  title: "Type",
                  width: 100,
                  align: "center",
                  render: (row) => {
                    if (row.kind === "topic")
                      return topicTypeLabel(row.summary.type);
                    const summary = snapshot.contentV2.quizzes.find(
                      (quiz) =>
                        quiz.topicId === row.quiz.contest &&
                        quiz.id === row.quiz.id,
                    );
                    return summary ? quizTypeLabel(summary.type) : row.quiz.type;
                  },
                  sortValue: (row) => {
                    if (row.kind === "topic") return topicTypeLabel(row.summary.type);
                    const summary = snapshot.contentV2.quizzes.find((quiz) => quiz.topicId === row.quiz.contest && quiz.id === row.quiz.id);
                    return summary ? quizTypeLabel(summary.type) : row.quiz.type;
                  },
                },
                {
                  key: "access",
                  title: marketplaceCopy.columns.access,
                  width: 148,
                  align: "center",
                  render: (row) => {
                    if (row.kind === "topic")
                      return <MarketplaceAccessBadge locale={locale} marketplace={row.summary.marketplace} />;
                    const topic = snapshot.contentV2.topics.find(
                      (candidate) => candidate.id === row.quiz.contest,
                    );
                    return (
                      <MarketplaceAccessBadge
                        locale={locale}
                        marketplace={row.quiz.marketplace}
                        inheritedAccess={marketplaceContentAccess(topic?.marketplace)}
                      />
                    );
                  },
                  sortValue: (row) => {
                    if (row.kind === "topic") return marketplaceContentAccess(row.summary.marketplace);
                    const topic = snapshot.contentV2.topics.find((candidate) => candidate.id === row.quiz.contest);
                    return marketplaceContentAccess(row.quiz.marketplace, marketplaceContentAccess(topic?.marketplace));
                  },
                },
                ...(showReviewStages ? stageColumns : [{
                  key: "publish",
                  title: "Review",
                  width: 136,
                  align: "center",
                  render: (row) => {
                    const review = row.kind === "topic"
                      ? (() => {
                          const { reviewed, total } = contentV2TopicReviewCounts(snapshot, row.summary.id);
                          return { kind: total > 0 && reviewed === total ? "current" : reviewed > 0 ? "changed" : "none", label: `${reviewed}/${total}` };
                        })()
                      : (() => { const value = contentV2QuizReviewStatus(snapshot, row.quiz); return { kind: value.kind === "full" ? "current" : value.kind === "partial" ? "changed" : "none", label: value.label }; })();
                    const tone: StatusBadgeTone =
                      review.kind === "current"
                        ? "success"
                        : review.kind === "changed"
                          ? "warning"
                          : "neutral";
                    return (
                      <StatusBadge
                        tone={tone}
                      >
                        {review.label}
                      </StatusBadge>
                    );
                  },
                  sortValue: (row) => {
                    if (row.kind === "quiz") {
                      const review = contentV2QuizReviewStatus(snapshot, row.quiz);
                      return review.total ? review.reviewed / review.total : 0;
                    }
                    const { reviewed, total } = contentV2TopicReviewCounts(snapshot, row.summary.id);
                    return total ? reviewed / total : 0;
                  },
                } satisfies DataColumn<TopicTreeRow>]),
                {
                  key: "state",
                  title: "State",
                  width: 112,
                  align: "center",
                  className: "manager-status-cell manager-market-state-table-cell",
                  render: (row) => {
                    const metadata = row.kind === "topic" ? row.summary.marketplace : row.quiz.marketplace;
                    const state = marketplaceStateLabel(metadata).state;
                    const quizReview = row.kind === "quiz" ? contentV2QuizReviewStatus(snapshot, row.quiz) : undefined;
                    return <MarketplaceStateCell locale={locale} value={state} target={row.kind === "topic" ? "topics" : "quizzes"} id={row.kind === "topic" ? row.summary.id : row.quiz.id} topicId={row.kind === "quiz" ? row.quiz.contest : undefined} api={managerApi} quizReview={row.kind === "quiz" && quizReview ? { manifestPath: row.quiz.manifestPath, reviewed: quizReview.reviewed, total: quizReview.total } : undefined} onSaved={(value) => toast.show({ title: marketplaceCopy.stateUpdated, description: marketplaceCopy.stateUpdatedDescription.replace("{state}", marketplaceCopy.states[value]), variant: "success" })} onError={(error) => toast.show({ title: marketplaceCopy.publishFailed, description: String(error), variant: "error" })} />;
                  },
                  sortValue: (row) => marketplaceStateLabel(row.kind === "topic" ? row.summary.marketplace : row.quiz.marketplace).state,
                },
                {
                  key: "preview",
                  title: marketplaceCopy.columns.preview,
                  width: 92,
                  align: "center",
                  className: "manager-status-cell",
                  render: (row) => {
                    const preview = row.kind === "topic"
                      ? row.summary.marketplace?.preview === true
                      : row.quiz.marketplace?.preview === true;
                    return <MarketplacePreviewCell locale={locale} value={preview} target={row.kind === "topic" ? "topics" : "quizzes"} id={row.kind === "topic" ? row.summary.id : row.quiz.id} topicId={row.kind === "quiz" ? row.quiz.contest : undefined} api={managerApi} onSaved={(enabled) => toast.show({ title: marketplaceCopy.previewUpdated, description: enabled ? marketplaceCopy.previewEnabled : marketplaceCopy.previewDisabled, variant: "success" })} onError={(error) => toast.show({ title: marketplaceCopy.publishFailed, description: String(error), variant: "error" })} />;
                  },
                  sortValue: (row) => (row.kind === "topic" ? row.summary.marketplace?.preview : row.quiz.marketplace?.preview) === true ? 1 : 0,
                },
                {
                  key: "sync",
                  title: "Sync status",
                  width: 144,
                  align: "center",
                  render: (row) => {
                    const value = marketplaceSyncPlanStatus(
                      syncPlan,
                      row.kind,
                      row.kind === "quiz" ? `${row.quiz.contest}/${row.quiz.id}` : row.summary.id,
                    );
                    const status = value === "current"
                      ? { kind: "current", label: "Up to date" }
                      : value === "needs-review"
                        ? { kind: "changed", label: "Needs review" }
                        : { kind: "changed", label: "Needs sync" };
                    const tone: StatusBadgeTone =
                      status.kind === "current"
                        ? "success"
                        : status.kind === "changed"
                          ? "warning"
                          : "neutral";
                    return (
                      <StatusBadge
                        tone={tone}
                      >
                        {status.label}
                      </StatusBadge>
                    );
                  },
                  sortValue: (row) => marketplaceSyncPlanStatus(
                    syncPlan,
                    row.kind,
                    row.kind === "quiz" ? `${row.quiz.contest}/${row.quiz.id}` : row.summary.id,
                  ),
                },
              ];
              return (
                <TreeDataTable
                  rows={rows}
                  columns={columns}
                  rowKey={(row) =>
                    row.kind === "topic"
                      ? `topic:${row.contest.id}`
                      : `quiz:${row.quiz.key}`
                  }
                  rowSearchText={(row) => row.kind === "topic"
                    ? `${row.contest.id} ${row.contest.title} ${row.contest.description}`
                    : `${row.quiz.id} ${row.quiz.title} ${row.quiz.grade ?? ""} ${row.quiz.round ?? ""} ${row.quiz.year ?? ""}`}
                  ariaLabel="Topics and quizzes"
                  emptyText="No matching topics."
                  singleExpand
                  onRowClick={(row) => {
                    if (row.kind === "topic") {
                      setPage({ kind: "contest", contest: row.contest.id });
                      setContestTab("quizzes");
                    } else {
                      openQuiz(row.quiz);
                    }
                  }}
                  onExpand={(row) =>
                    topicsView === "tree" && row.kind === "topic"
                      ? loadTreeTopicQuizzes(row.contest.id)
                      : undefined
                  }
                  renderIdentity={(row, _depth, toggle) => row.kind === "topic"
                    ? <TopicQuizTreeIdentity toggle={toggle} topicId={row.contest.id} reference={row.contest.settings.book.icon} title={row.contest.title} description={row.contest.description || row.contest.id} kind="topic" count={row.summary.quizCount} />
                    : <TopicQuizTreeIdentity
                        toggle={toggle}
                        topicId={row.quiz.contest}
                        reference={row.quiz.icon}
                        title={row.quiz.title}
                        description={row.quiz.id}
                        kind="quiz"
                        dynamic={row.quiz.dynamic}
                        indicator={<QuizTitleIndicators
                          aiGenerated={aiQuizKeys.has(`${row.quiz.contest}/${row.quiz.id}`)}
                          deprecated={row.quiz.deprecated}
                          locale={locale}
                        />}
                      />}
                />
              );
              })()}
            </div>
          )}
    </>
  );
}
