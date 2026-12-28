import { useEffect, useState } from "react";
import { Folder, FolderOpen, Pencil, Undo2 } from "lucide-react";
import type { AppSettings, ContentV2QuizSummary, QuizSummary, RepositoryViewData } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import { TopicQuizIcon } from "../../components/TopicQuizTreeIdentity";
import { v3ContentRoute, v3TopicRelativePath } from "../../domain/content-v3-folders";
import { gradesLabel, orderV3FolderRowsByRecent, v3RowGrades, v3FolderRows, v3QuizReviewSummary, type V3FolderRow } from "../../domain/v3-folder-rows";
import { quizMarkKey, useQuizDuplicateMarks } from "./useQuizDuplicateMarks";
import { quizSlot } from "../../domain/contest-coverage";
import type { TopicRecentActivity } from "../../domain/recent-activity";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";

const quizReviewCopy = {
  en: { reviewed: "{reviewed}/{count} quizzes reviewed", label: "{reviewed} of {count} quizzes reviewed", loading: "Loading review status" },
  vi: { reviewed: "{reviewed}/{count} bài đã duyệt", label: "{reviewed} trên {count} bài đã duyệt", loading: "Đang tải trạng thái duyệt" },
};

/**
 * The folder overview lists topics without their quizzes. For a folder page, this loads the quizzes of the topics
 * listed directly in it (not nested folders), all in parallel, so each topic row can show its quizzes' review status.
 * Returns quizzes by topic ID; a topic that is still loading is missing from the map.
 */
function useDirectTopicQuizzes(enabled: boolean, snapshot: RepositoryViewData | null, currentPath: string) {
  const [quizzesByTopic, setQuizzesByTopic] = useState<Record<string, ContentV2QuizSummary[]>>({});
  const topicIds = enabled && snapshot ? snapshot.contentV2.topics
    .filter(topic => topic.quizCount > 0 && topic.questionCount === undefined
      && v3TopicRelativePath(topic.filePath).split("/").slice(0, -1).join("/") === currentPath)
    .map(topic => topic.id).sort() : [];
  const key = topicIds.join("|");
  useEffect(() => {
    setQuizzesByTopic({});
    if (!key) return;
    let active = true;
    for (const topicId of key.split("|"))
      void window.getgo.loadContentV2Route(topicId, "v3").then(result => {
        if (active) setQuizzesByTopic(previous => ({ ...previous,
          [topicId]: result.content.quizzes.filter(quiz => quiz.topicId === topicId) }));
      }).catch(() => {
        if (active) setQuizzesByTopic(previous => ({ ...previous, [topicId]: [] }));
      });
    return () => { active = false; };
  }, [key]);
  return quizzesByTopic;
}

/**
 * One level of the Content V3 folder tree. The Quizzes page and the Firebase Dev and Prod pages show the same
 * table; Dev and Prod add their deploy columns with `extraColumns`.
 */
export function V3FolderContentsTable({ locale, snapshot, currentPath, query, recentActivity, rootRoute, onRouteChange, openQuiz, setPage, extraColumns = [], hiddenColumns = [], rowFilter, emptyText, onOpenQuizRow, onEditQuiz }: {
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
  /** Opens a quiz's edit drawer (the one its quiz page has) from its row, over the list. */
  onEditQuiz?(quiz: QuizSummary): void;
  /** Narrows the rows further (the Dev and Prod pages' sync filter). */
  rowFilter?(row: V3FolderRow): boolean;
  /** Shown when the folder has rows but none pass the query or filter. */
  emptyText?: string;
}) {
  const copy = (locale === "vi" ? vi : en).contentV3Folders;
  const reviewCopy = quizReviewCopy[locale === "vi" ? "vi" : "en"];
  const directTopicQuizzes = useDirectTopicQuizzes(!hiddenColumns.includes("review"), snapshot, currentPath);
  const toast = ui.useToast();
  const marks = useQuizDuplicateMarks(currentPath);
  const [hideMarked, setHideMarked] = useState(false);
  const markKey = (row: V3FolderRow) => row.kind === "quiz" && row.contentQuiz ? quizMarkKey(row.contentQuiz.topicId, row.contentQuiz.id) : undefined;
  const markOf = (row: V3FolderRow) => { const key = markKey(row); return key ? marks.of(key) : undefined; };
  const keptTitle = (keep: string) => snapshot?.contentV2.quizzes.find(quiz => quizMarkKey(quiz.topicId, quiz.id) === keep)?.title ?? keep.replace(/^quiz:[^/]*\//, "");
  const normalizedQuery = query?.trim().toLocaleLowerCase() ?? "";
  const folderRows = snapshot ? v3FolderRows(snapshot, currentPath, locale === "vi" ? "vi" : "en") : [];
  const allRows = recentActivity && snapshot ? orderV3FolderRowsByRecent(folderRows, snapshot, recentActivity) : folderRows;
  const rows = allRows.filter(row =>
    (!normalizedQuery || `${row.title} ${row.description} ${row.kind}`.toLocaleLowerCase().includes(normalizedQuery)) && (!rowFilter || rowFilter(row)) && !(hideMarked && markOf(row)));
  const markedCount = allRows.filter(markOf).length;
  const open = (row: V3FolderRow) => {
    if (row.kind === "quiz") return onOpenQuizRow ? onOpenQuizRow(row) : row.quiz ? openQuiz?.(row.quiz) : undefined;
    onRouteChange(v3ContentRoute(rootRoute, row.path));
    setPage?.(row.topic ? { kind: "contest", contest: row.topic.id } : { kind: "contests" });
  };
  const reviewCounts = (row: V3FolderRow) => {
    const loadedQuizzes = row.topic ? directTopicQuizzes[row.topic.id] : undefined;
    if (loadedQuizzes) {
      const summary = v3QuizReviewSummary(loadedQuizzes);
      return { total: summary.questionCount, static: summary.staticReviewedQuestionCount,
        dynamic: summary.dynamicReviewedQuestionCount, quizzes: { reviewed: summary.reviewedQuizCount, count: summary.quizCount } };
    }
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
  // The review column's filter: every question reviewed (static and dynamic), some, or none.
  const reviewState = (row: V3FolderRow) => {
    const counts = reviewCounts(row);
    if (!counts) return undefined;
    const reviewed = Math.min(counts.static, counts.dynamic);
    return counts.total > 0 && reviewed === counts.total ? "done" : counts.static + counts.dynamic > 0 ? "partial" : "none";
  };
  // A quiz's year as the coverage table reads it: its stored year, else the one in its title or ID.
  const yearOf = (row: V3FolderRow) => row.kind === "quiz" && row.contentQuiz
    ? quizSlot({ topicId: row.contentQuiz.topicId, quizId: row.contentQuiz.id, title: row.contentQuiz.title, ...(row.contentQuiz.year ? { storedYear: String(row.contentQuiz.year) } : {}) }).year
    : undefined;
  const typeLabel = (row: V3FolderRow) => row.kind === "quiz" ? copy.quiz : row.kind === "folder" ? copy.folder : copy.topic;
  const reviewCountTone = (reviewed: number, total: number) =>
    total > 0 && reviewed === total ? "success" : reviewed > 0 ? "warning" : "danger";
  // The folder overview carries topics only; a topic's quizzes arrive when its page loads them.
  const currentTopic = snapshot?.contentV2.topics.find(topic => v3TopicRelativePath(topic.filePath) === currentPath);
  // While the folder (or a topic's quizzes) loads, the table keeps its columns and shows skeleton rows.
  const loading = !snapshot || Boolean(currentTopic && currentTopic.quizCount > 0
    && !snapshot.contentV2.quizzes.some(quiz => quiz.topicId === currentTopic.id));
  // A quiz whose files cannot be read is left out of the rows: say so, never show its folder as empty.
  const unread = new Set((snapshot?.issues ?? []).map(issue => issue.path)).size;
  const unreadBanner = unread > 0 && <ui.Banner tone="warning">{copy.unreadFiles.replace("{count}", String(unread))
    .replace("{file}", snapshot!.issues[0].path).replace("{error}", snapshot!.issues[0].message.replace(/\s+/g, " ").slice(0, 200))}</ui.Banner>;
  if (!loading && !allRows.length) return unreadBanner || <ui.EmptyState icon={<FolderOpen />} title={copy.emptyFolder}
    description={copy.emptyFolderDescription} />;
  const table = <ui.DataTable rows={rows} rowKey={row => `${row.kind}:${row.path}`} ariaLabel={copy.folderContents}
    loading={loading && Math.min(Math.max(currentTopic?.quizCount ?? 6, 1), 8)} loadingLabel={locale === "vi" ? "Đang tải bài thi" : "Loading quizzes"}
    emptyText={emptyText ?? copy.emptyFolder} onRowClick={open} filterAllLabel={copy.filterAll} filterEmptyText={copy.filterEmpty} columns={([
      { key: "name", title: copy.name, filter: { type: "text", placeholder: copy.filterName, value: row => `${row.title} ${row.description}` },
        sortValue: row => row.title, render: row => <div className="v3-folder-entry">
        {row.kind === "folder"
          ? <span className="manager-list-icon manager-list-icon-default" aria-hidden="true"><Folder /></span>
          : <TopicQuizIcon topicId={row.topic?.id ?? row.quiz?.contest ?? row.contentQuiz?.topicId ?? ""} reference={row.topic?.icon ?? row.quiz?.icon ?? row.contentQuiz?.icon}
              label={row.title} kind={row.kind} />}
        <div className="v3-folder-entry-copy">
          {/* Right after the name on its line, as the page header's pencil sits after its title; its own click (the row's opens the quiz). */}
          {onEditQuiz && row.kind === "quiz" && row.quiz
            ? <div className="v3-folder-entry-name"><strong>{row.title}</strong>
              <ui.Button variant="icon" className="v3-folder-entry-edit" icon={<Pencil />} aria-label={copy.editInfo} title={copy.editInfo}
                onClick={event => { event.stopPropagation(); onEditQuiz(row.quiz!); }} /></div>
            : <strong>{row.title}</strong>}
          <span>{row.description}</span></div>
        {/* Marked on the Contests pages as a copy of a better quiz: still listed, and the mark can be removed here. */}
        {(() => {
          const mark = markOf(row);
          if (!mark) return null;
          const unmark = () => void marks.unmark(markKey(row)!).catch(cause =>
            toast.show({ title: copy.unmarkDuplicateFailed, description: cause instanceof Error ? cause.message : String(cause), variant: "error" }));
          return <span className="v3-folder-entry-mark" onClick={event => event.stopPropagation()}>
            <ui.StatusBadge tone="warning">{copy.markedDuplicate.replace("{title}", keptTitle(mark.keep))}</ui.StatusBadge>
            <ui.Button variant="icon" icon={<Undo2 />} aria-label={copy.unmarkDuplicate} title={copy.unmarkDuplicate} onClick={unmark} />
          </span>;
        })()}
      </div> },
      { key: "type", title: copy.type, width: 120, filter: { type: "multi-select", value: typeLabel }, render: typeLabel },
      { key: "grades", title: copy.grades, width: 110, align: "center",
        filter: { type: "multi-select", value: row => gradesLabel(v3RowGrades(row, snapshot?.contentV2.topics ?? [])) || undefined }, render: row =>
        gradesLabel(v3RowGrades(row, snapshot?.contentV2.topics ?? [])) || "—" },
      { key: "year", title: copy.year, width: 100, align: "center", sortValue: row => yearOf(row) ?? 0,
        filter: { type: "multi-select", value: row => yearOf(row)?.toString() }, render: row => yearOf(row) ?? "" },
      { key: "items", title: copy.items, width: 100, align: "center", render: row =>
        row.topic?.quizCount ?? row.contentQuiz?.questionCount ?? row.quiz?.questionCount ?? row.folderTotals?.quizCount ?? "—" },
      { key: "review", title: copy.review, width: 170, align: "right", filter: { type: "multi-select", value: reviewState, options: [
        { value: "done", label: copy.filterReviewDone }, { value: "partial", label: copy.filterReviewPartial }, { value: "none", label: copy.filterReviewNone }] },
        render: row => {
        const counts = reviewCounts(row);
        if (!counts && row.topic && row.topic.quizCount > 0 && row.topic.questionCount === undefined
          && !hiddenColumns.includes("review") && !directTopicQuizzes[row.topic.id])
          return <ui.Skeleton width={90} label={reviewCopy.loading} />;
        if (!counts) return "—";
        const label = copy.reviewSummary
          .replace("{static}", String(counts.static))
          .replace("{dynamic}", String(counts.dynamic))
          .replace("{total}", String(counts.total));
        const questionCounts = <span className="v3-review-counts" aria-label={label}>
          <span className={`is-${reviewCountTone(counts.static, counts.total)}`}>{counts.static}</span>
          <span aria-hidden="true">/</span>
          <span className={`is-${reviewCountTone(counts.dynamic, counts.total)}`}>{counts.dynamic}</span>
          <span aria-hidden="true">/</span>
          <span>{counts.total}</span>
        </span>;
        const quizzes = "quizzes" in counts ? counts.quizzes : undefined;
        if (!quizzes) return questionCounts;
        const fill = (text: string) => text.replace("{reviewed}", String(quizzes.reviewed)).replace("{count}", String(quizzes.count));
        return <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-end", gap: 2 }}>
          {questionCounts}
          <span className="v3-review-counts" aria-label={fill(reviewCopy.label)} style={{ fontSize: "0.85em" }}>
            <span className={`is-${reviewCountTone(quizzes.reviewed, quizzes.count)}`}>{fill(reviewCopy.reviewed)}</span>
          </span>
        </span>;
      } },
      ...extraColumns,
    ] satisfies ui.DataColumn<V3FolderRow>[]).filter(column => !hiddenColumns.includes(column.key))} />;
  if (!markedCount) return unreadBanner ? <>{unreadBanner}{table}</> : table;
  return <>
    {unreadBanner}
    <div className="v3-folder-marks">
      <span>{copy.markedDuplicates.replace("{count}", String(markedCount))}</span>
      <ui.Toggle variant="button" checked={hideMarked} onCheckedChange={setHideMarked} ariaLabel={copy.hideDuplicates}
        checkedLabel={copy.hideDuplicates} uncheckedLabel={copy.hideDuplicates} />
    </div>
    {table}
  </>;
}
