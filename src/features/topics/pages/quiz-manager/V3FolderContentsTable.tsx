import { Folder, FolderOpen } from "lucide-react";
import type { AppSettings, QuizSummary, RepositoryViewData } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import { TopicQuizIcon } from "../../components/TopicQuizTreeIdentity";
import { v3ContentRoute, v3TopicRelativePath } from "../../domain/content-v3-folders";
import { orderV3FolderRowsByRecent, v3FolderRows, type V3FolderRow } from "../../domain/v3-folder-rows";
import type { TopicRecentActivity } from "../../domain/recent-activity";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";

/**
 * One level of the Content V3 folder tree. The Quizzes page and the Firebase Dev and Prod pages show the same
 * table; Dev and Prod add their deploy columns with `extraColumns`.
 */
export function V3FolderContentsTable({ locale, snapshot, currentPath, query, recentActivity, rootRoute, onRouteChange, openQuiz, setPage, extraColumns = [], hiddenColumns = [], rowFilter, emptyText, onOpenQuizRow }: {
  locale: AppSettings["locale"];
  /** Null while the folder loads: the table then shows its columns with skeleton rows. */
  snapshot: RepositoryViewData | null;
  currentPath: string;
  query?: string;
  recentActivity?: TopicRecentActivity;
  rootRoute: string;
  onRouteChange(route: string): void;
  openQuiz?(quiz: QuizSummary): void;
  setPage?(page: { kind: "contests" } | { kind: "contest"; contest: string }): void;
  extraColumns?: ui.DataColumn<V3FolderRow>[];
  /** Keys of this table's own columns to leave out (the Dev and Prod pages drop "review"). */
  hiddenColumns?: string[];
  /** Opens a quiz row instead of `openQuiz` (the Dev and Prod pages open their Firebase preview). */
  onOpenQuizRow?(row: V3FolderRow): void;
  /** Narrows the rows further (the Dev and Prod pages' sync filter). */
  rowFilter?(row: V3FolderRow): boolean;
  /** Shown when the folder has rows but none pass the query or filter. */
  emptyText?: string;
}) {
  const copy = (locale === "vi" ? vi : en).contentV3Folders;
  const normalizedQuery = query?.trim().toLocaleLowerCase() ?? "";
  const folderRows = snapshot ? v3FolderRows(snapshot, currentPath) : [];
  const allRows = recentActivity && snapshot ? orderV3FolderRowsByRecent(folderRows, snapshot, recentActivity) : folderRows;
  const rows = allRows.filter(row =>
    (!normalizedQuery || `${row.title} ${row.description} ${row.kind}`.toLocaleLowerCase().includes(normalizedQuery)) && (!rowFilter || rowFilter(row)));
  const open = (row: V3FolderRow) => {
    if (row.kind === "quiz") return onOpenQuizRow ? onOpenQuizRow(row) : row.quiz ? openQuiz?.(row.quiz) : undefined;
    onRouteChange(v3ContentRoute(rootRoute, row.path));
    setPage?.(row.topic ? { kind: "contest", contest: row.topic.id } : { kind: "contests" });
  };
  const reviewCounts = (row: V3FolderRow) => {
    const source = row.topic ?? row.contentQuiz ?? row.folderTotals;
    // Folder-level overviews skip question files: counts show once a topic's page has loaded them.
    if (!source || source.questionCount === undefined) return null;
    const total = source.questionCount;
    return {
      total,
      static: source.staticReviewedQuestionCount ?? 0,
      dynamic: source.dynamicReviewedQuestionCount ?? 0,
    };
  };
  const reviewCountTone = (reviewed: number, total: number) =>
    total > 0 && reviewed === total ? "success" : reviewed > 0 ? "warning" : "danger";
  // The folder overview carries topics only; a topic's quizzes arrive when its page loads them.
  const currentTopic = snapshot?.contentV2.topics.find(topic => v3TopicRelativePath(topic.filePath) === currentPath);
  // While the folder (or a topic's quizzes) loads, the table keeps its columns and shows skeleton rows.
  const loading = !snapshot || Boolean(currentTopic && currentTopic.quizCount > 0
    && !snapshot.contentV2.quizzes.some(quiz => quiz.topicId === currentTopic.id));
  if (!loading && !allRows.length) return <ui.EmptyState icon={<FolderOpen />} title={copy.emptyFolder}
    description={copy.emptyFolderDescription} />;
  return <ui.DataTable rows={rows} rowKey={row => `${row.kind}:${row.path}`} ariaLabel={copy.folderContents}
    loading={loading && Math.min(Math.max(currentTopic?.quizCount ?? 6, 1), 8)} loadingLabel={locale === "vi" ? "Đang tải bài thi" : "Loading quizzes"}
    emptyText={emptyText ?? copy.emptyFolder} onRowClick={open} columns={([
      { key: "name", title: copy.name, render: row => <div className="v3-folder-entry">
        {row.kind === "folder"
          ? <span className="manager-list-icon manager-list-icon-default" aria-hidden="true"><Folder /></span>
          : <TopicQuizIcon topicId={row.topic?.id ?? row.quiz?.contest ?? row.contentQuiz?.topicId ?? ""} reference={row.topic?.icon ?? row.quiz?.icon ?? row.contentQuiz?.icon}
              label={row.title} kind={row.kind} />}
        <div className="v3-folder-entry-copy"><strong>{row.title}</strong><span>{row.description}</span></div>
      </div> },
      { key: "type", title: copy.type, width: 120, render: row =>
        row.kind === "quiz" ? copy.quiz : row.kind === "folder" ? copy.folder : copy.topic },
      { key: "items", title: copy.items, width: 100, align: "center", render: row =>
        row.topic?.quizCount ?? row.contentQuiz?.questionCount ?? row.quiz?.questionCount ?? row.folderTotals?.quizCount ?? "—" },
      { key: "review", title: copy.review, width: 150, align: "right", render: row => {
        const counts = reviewCounts(row);
        if (!counts) return "—";
        const label = copy.reviewSummary
          .replace("{static}", String(counts.static))
          .replace("{dynamic}", String(counts.dynamic))
          .replace("{total}", String(counts.total));
        return <span className="v3-review-counts" aria-label={label}>
          <span className={`is-${reviewCountTone(counts.static, counts.total)}`}>{counts.static}</span>
          <span aria-hidden="true">/</span>
          <span className={`is-${reviewCountTone(counts.dynamic, counts.total)}`}>{counts.dynamic}</span>
          <span aria-hidden="true">/</span>
          <span>{counts.total}</span>
        </span>;
      } },
      ...extraColumns,
    ] satisfies ui.DataColumn<V3FolderRow>[]).filter(column => !hiddenColumns.includes(column.key))} />;
}
