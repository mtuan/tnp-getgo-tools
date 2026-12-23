import { v3ContentRoute, v3FolderCrumbLabels, v3TopicRelativePath } from "../../topics/domain/content-v3-folders";
import type { AppSettings, ContestQuizQuestionRecord } from "../../../shared/domain/models";
import type { ContentV2Question, ContentV2Quiz } from "../../topics/domain/content-v2";
import { toManagerQuestion } from "../../topics/pages/ContentV2QuizManager";
import { localizedText } from "../../../shared/domain/localized-text";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

export type QuestionEditRouteInfo = { topicId: string; quizId: string; question: string; dataset?: "v3" };
export type LoadedV2QuestionEdit = {
  stored: ContentV2Question;
  record: ContestQuizQuestionRecord;
  quiz: ContentV2Quiz;
  manifestPath: string;
  questionNumber: number;
  learnerContext: {
    topicGrades: number[];
    recommendedAgeRange?: { minimum: number; maximum: number };
  };
  crumbLabels: Record<string, string>;
  navigationItems: Array<{ value: string; label: string; description?: string; reviewed: boolean; ignoredLabel?: string }>;
};

export async function loadV2QuestionEdit({
  routeInfo,
  locale,
  stage,
  includeNavigation = true,
  loadFailed,
  questionLabel,
}: {
  routeInfo: QuestionEditRouteInfo;
  locale: AppSettings["locale"];
  stage: "static" | "dynamic";
  includeNavigation?: boolean;
  loadFailed: string;
  questionLabel: string;
}): Promise<LoadedV2QuestionEdit> {
  // A question page reads only its own quiz folder, never the rest of the topic.
  const data = await window.getgo.loadContentV2Route(routeInfo.topicId, routeInfo.dataset, routeInfo.quizId);
  if (routeInfo.dataset === "v3" && data.dataset !== "v3")
    throw new Error((locale === "vi" ? vi : en).contentV3Migration.workspaceUnavailable);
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
    window.getgo.loadContentV2Quiz(routeInfo.topicId, routeInfo.quizId, routeInfo.dataset),
    ...(includeNavigation ? summaries : [questionSummary]).map((item) => window.getgo.loadContentV2Question(
      routeInfo.topicId, routeInfo.quizId, item.id, routeInfo.dataset,
    )),
  ]);
  const stored = storedQuestions.find((item) => item.id === questionSummary.id);
  if (!stored || stored.type !== "competition-question") throw new Error(loadFailed);
  const record = toManagerQuestion(stored) as ContestQuizQuestionRecord;
  const translations = locale === "vi" ? vi : en;
  const base = routeInfo.dataset === "v3" ? "/v2/topics/content-v3" : "/v2/topics/content";
  const topicRoute = routeInfo.dataset === "v3" && topicSummary
    ? v3ContentRoute(base, v3TopicRelativePath(topicSummary.filePath))
    : `${base}/${encodeURIComponent(routeInfo.topicId)}`;
  const quizRoute = `${topicRoute}/quizzes/${encodeURIComponent(routeInfo.quizId)}`;
  const detailRoute = `${quizRoute}/${encodeURIComponent(stored.id)}`;
  return {
    stored,
    record,
    quiz,
    manifestPath: quizSummary.filePath,
    questionNumber: Number(record.question_no),
    learnerContext: {
      topicGrades: topicSummary?.grades ?? [],
      ...(topicSummary?.recommendedAgeRange
        ? { recommendedAgeRange: topicSummary.recommendedAgeRange }
        : {}),
    },
    // The header's crumbs come from the route; these name its folders, topic, quiz and question.
    crumbLabels: {
      ...(routeInfo.dataset === "v3" ? v3FolderCrumbLabels(base, data.content.topics, locale, translations.contentV3Folders.other) : {}),
      [topicRoute]: topicSummary ? localizedText(topicSummary.localizedTitle ?? topicSummary.title, locale) : routeInfo.topicId,
      [quizRoute]: quiz.title,
      [detailRoute]: questionLabel.replace("{number}", String(record.question_no)),
      [`${quizRoute}/${encodeURIComponent(routeInfo.question)}`]: questionLabel.replace("{number}", String(record.question_no)),
    },
    navigationItems: includeNavigation ? summaries.map((item, index) => {
      const navigationQuestion = storedQuestions[index];
      return {
        value: item.id,
        label: questionLabel.replace("{number}", String(item.order + 1)),
        description: item.category,
        reviewed: navigationQuestion?.type === "competition-question"
          && Boolean(navigationQuestion.reviewStages?.[stage]),
        ignoredLabel: item.syncIgnored ? translations.quizCompare.syncIgnoredBadge : undefined,
      };
    }) : [],
  };
}
