import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { AppSettings, ContentV2QuizSummary, ContentV2TopicSummary } from "../../../shared/domain/models";
import { localizedText } from "../../../shared/domain/localized-text";
import { v3TopicRelativePath } from "../../topics/domain/content-v3-folders";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

/** Fully reviewed: every question has both its static and its dynamic review, as Bài thi V3 requires. */
const quizReady = (quiz: ContentV2QuizSummary) => quiz.questionCount > 0
  && (quiz.staticReviewedQuestionCount ?? quiz.reviewedQuestionCount) === quiz.questionCount
  && (quiz.dynamicReviewedQuestionCount ?? quiz.reviewedQuestionCount) === quiz.questionCount;

type TopicRow = { topic: ContentV2TopicSummary; folder: string; ready: number; total: number };
let cache: { topics: ContentV2TopicSummary[]; quizzes: ContentV2QuizSummary[] } | null = null;

/**
 * Bài thi V2: Content V3 topics sent to Firebase in the old V2 data format (getgo-content-v2 catalog, quizzes,
 * questions, marketplace), for the web and app versions that read V2 data. One row per topic, as V2 has no folders.
 */
export function ContentV2FormatDeployPanel({ locale, title, tabs }: {
  locale: AppSettings["locale"];
  title: string;
  tabs: ReactNode;
}) {
  const copy = (locale === "vi" ? vi : en).v2Workflow;
  const [content, setContent] = useState(cache);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void window.getgo.loadContentV2Route(undefined, "v3").then((data) => {
      cache = { topics: data.content.topics, quizzes: data.content.quizzes };
      if (active) setContent(cache);
    }, (cause) => { if (active) setError(cause instanceof Error ? cause.message : String(cause)); });
    return () => { active = false; };
  }, []);
  const rows = useMemo<TopicRow[]>(() => (content?.topics ?? []).map((topic) => {
    const quizzes = content!.quizzes.filter((quiz) => quiz.topicId === topic.id);
    return {
      topic,
      folder: v3TopicRelativePath(topic.filePath).split("/").slice(0, -1).join(" / "),
      ready: quizzes.filter(quizReady).length,
      total: quizzes.length,
    };
  }), [content]);
  const columns: ui.DataColumn<TopicRow>[] = [
    { key: "topic", title: copy.contentV3Name, render: (row) => <span>
      <strong>{localizedText(row.topic.localizedTitle ?? row.topic.title, locale)}</strong>
      <small className="ui-table-secondary">{row.topic.id}</small>
    </span>, sortValue: (row) => row.topic.title },
    { key: "folder", title: copy.contentV2FormatFolder, render: (row) => row.folder || "—", sortValue: (row) => row.folder },
    { key: "quizzes", title: copy.contentV2FormatReadyQuizzes, align: "right", width: 160,
      render: (row) => copy.contentV2FormatReadyCount.replace("{ready}", String(row.ready)).replace("{total}", String(row.total)),
      sortValue: (row) => row.ready },
  ];
  return <>
    <ui.PageHeader title={title} />
    {tabs}
    {error && <ui.ErrorFrame message={error} />}
    <ui.Banner tone="info">{copy.contentV2FormatComing}</ui.Banner>
    <ui.DataTable rows={rows} columns={columns} rowKey={(row) => row.topic.id} ariaLabel={copy.environmentTabQuizzesV2}
      loading={!content && !error} loadingLabel={copy.contentV3Loading} defaultSort={{ key: "folder" }} emptyText={copy.contentV3FilterEmpty} />
  </>;
}
