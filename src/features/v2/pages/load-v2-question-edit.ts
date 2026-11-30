import type { AppSettings, ContestQuizQuestionRecord } from "../../../shared/domain/models";
import type { BreadcrumbItem } from "../../../shared/ui";
import type { ContentV2Question, ContentV2Quiz } from "../../topics/domain/content-v2";
import { toManagerQuestion } from "../../topics/pages/ContentV2QuizManager";
import { localizedText } from "../../../shared/domain/localized-text";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

export type QuestionEditRouteInfo = { topicId: string; quizId: string; question: string };
export type LoadedV2QuestionEdit = {
  stored: ContentV2Question;
  record: ContestQuizQuestionRecord;
  quiz: ContentV2Quiz;
  manifestPath: string;
  questionNumber: number;
  breadcrumbs: BreadcrumbItem[];
  navigationItems: Array<{ value: string; label: string; description?: string; reviewed: boolean }>;
};

export async function loadV2QuestionEdit({
  routeInfo,
  locale,
  stage,
  onNavigate,
  loadFailed,
  questionLabel,
}: {
  routeInfo: QuestionEditRouteInfo;
  locale: AppSettings["locale"];
  stage: "static" | "dynamic";
  onNavigate(route: string): void;
  loadFailed: string;
  questionLabel: string;
}): Promise<LoadedV2QuestionEdit> {
  const data = await window.getgo.loadContentV2Route(routeInfo.topicId);
  const topicSummary = data.content.topics.find((item) => item.id === routeInfo.topicId);
  const quizSummary = data.content.quizzes.find(
    (item) => item.topicId === routeInfo.topicId && item.id === routeInfo.quizId,
  );
  const summaries = data.content.questions.filter((item) =>
    item.topicId === routeInfo.topicId && item.quizId === routeInfo.quizId
    && item.type === "competition-question"
  ).sort((left, right) => left.order - right.order);
  const questionSummary = summaries.find((item) =>
    item.id === routeInfo.question || String(item.order + 1) === routeInfo.question
  );
  if (!quizSummary || !questionSummary) throw new Error(loadFailed);
  const [quiz, ...storedQuestions] = await Promise.all([
    window.getgo.loadContentV2Quiz(routeInfo.topicId, routeInfo.quizId),
    ...summaries.map((item) => window.getgo.loadContentV2Question(
      routeInfo.topicId, routeInfo.quizId, item.id,
    )),
  ]);
  const stored = storedQuestions.find((item) => item.id === questionSummary.id);
  if (!stored || stored.type !== "competition-question") throw new Error(loadFailed);
  const record = toManagerQuestion(stored) as ContestQuizQuestionRecord;
  const copy = (locale === "vi" ? vi : en).v2Dashboard;
  const topicRoute = `/v2/topics/content/${encodeURIComponent(routeInfo.topicId)}`;
  const quizRoute = `${topicRoute}/quizzes/${encodeURIComponent(routeInfo.quizId)}`;
  const detailRoute = `${quizRoute}/${encodeURIComponent(stored.id)}`;
  return {
    stored,
    record,
    quiz,
    manifestPath: quizSummary.filePath,
    questionNumber: Number(record.question_no),
    breadcrumbs: [
      { label: copy.topics, onClick: () => onNavigate("/v2/topics/content") },
      {
        label: topicSummary
          ? localizedText(topicSummary.localizedTitle ?? topicSummary.title, locale)
          : routeInfo.topicId,
        onClick: () => onNavigate(topicRoute),
      },
      { label: quiz.title, onClick: () => onNavigate(`${quizRoute}?tab=questions`) },
      { label: questionLabel.replace("{number}", String(record.question_no)), onClick: () => onNavigate(detailRoute) },
    ],
    navigationItems: summaries.map((item, index) => {
      const navigationQuestion = storedQuestions[index];
      return {
        value: item.id,
        label: questionLabel.replace("{number}", String(item.order + 1)),
        description: item.category,
        reviewed: navigationQuestion?.type === "competition-question"
          && Boolean(navigationQuestion.reviewStages?.[stage]),
      };
    }),
  };
}
