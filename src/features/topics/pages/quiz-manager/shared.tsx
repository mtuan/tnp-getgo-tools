import { useEffect } from "react";
import { Save } from "lucide-react";
import type {
  AppSettings,
  QuizQuestionRecord,
  QuizSummary,
  RepositoryViewData,
  SpeechLanguage,
  SpeechLanguageSettings,
  DesktopApi,
} from "../../../../shared/domain/models";
import { Button } from "../../../../shared/ui/Button";
import { useSaveShortcut } from "../../../../shared/ui/useSaveShortcut";
import type { QuestionEditorTab } from "../../../quiz-editor/components/QuestionEditorTabs";
import type { AlphabetEditorTab } from "../../../quiz-editor/components/AlphabetLetterEditor";
import { deprecatedQuizTabs, rememberedQuizTab } from "./quiz-tab-preference";
import { v3TopicRelativePath } from "../../domain/content-v3-folders";
import { quizMarkerIndex } from "../../../../shared/domain/quiz-route-marker";

export function openStaticQuestionEditor(
  record: QuizQuestionRecord,
  records: QuizQuestionRecord[],
  select: (index: number) => void,
  setDraft: (record: QuizQuestionRecord) => void,
  setTab: (tab: QuestionEditorTab) => void,
  setQuestion: (question: string) => void,
) {
  const index = records.findIndex((item) => String(item.question_no) === String(record.question_no));
  if (index < 0) return;
  select(index);
  setDraft(structuredClone(record));
  setTab("static");
  setQuestion(String(record.question_no));
}

export interface QuizManagerProps {
  locale: AppSettings["locale"];
  speechSettings: AppSettings["speech"];
  snapshot: RepositoryViewData;
  initialRoute?: string;
  onSnapshotChange(snapshot: RepositoryViewData): void;
  onRouteChange(route: string, options?: { reopen?: boolean }): void;
  onOpenJobs(): void;
  onBackActionChange(action: (() => void) | null): void;
  onSpeechSettingsChange(
    language: SpeechLanguage,
    settings: SpeechLanguageSettings,
  ): Promise<void>;
  api?: QuizManagerApi;
  routeMode?: "legacy" | "topics";
  version?: "v1" | "v2";
  dataset?: "v2" | "v3";
}

export function QuestionEditorKeyboardShortcuts({
  onSave,
  onNewQuestion,
  saveDisabled,
  newQuestionDisabled,
}: {
  onSave(): void;
  onNewQuestion(): void;
  saveDisabled: boolean;
  newQuestionDisabled: boolean;
}) {
  useSaveShortcut({ enabled: !saveDisabled, onSave });
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey)
        return;
      const key = event.key.toLowerCase();
      if (key === "n") {
        event.preventDefault();
        if (!newQuestionDisabled) onNewQuestion();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [newQuestionDisabled, onNewQuestion]);
  return null;
}

export function QuestionOrderActions({
  dirty,
  busy,
  onCancel,
  onSave,
}: {
  dirty: boolean;
  busy: boolean;
  onCancel(): void;
  onSave(): void;
}) {
  useSaveShortcut({ enabled: dirty && !busy, onSave });
  return (
    <>
      <Button
        variant="outline"
        color="neutral"
        disabled={busy}
        onClick={onCancel}
      >
        Cancel
      </Button>
      <Button
        icon={<Save size={15} />}
        variant="solid"
        loading={busy}
        disabled={!dirty || busy}
        onClick={onSave}
      >
        Save order
      </Button>
    </>
  );
}

export type QuizManagerApi = Pick<
  DesktopApi,
  | "getAiMigrationJobs"
  | "loadQuizQuestions"
  | "loadAlphabetDictionary"
  | "saveAlphabetDictionary"
  | "migrateLegacyQuizzes"
  | "saveQuizQuestion"
  | "markAllQuizQuestionsReviewed"
  | "resetQuizQuestion"
  | "showQuizQuestionInFolder"
  | "showInFolder"
  | "deleteQuiz"
  | "publishQuiz"
  | "reorderQuizQuestions"
  | "createQuizQuestion"
  | "startAiMigrationJob"
  | "startTopicAiMigrationJob"
  | "startAllTopicsAiMigrationJob"
  | "updateQuiz"
  | "deleteQuizQuestion"
  | "deleteContest"
  | "updateContest"
  | "createContest"
  | "createQuiz"
  | "publishContentV2Topic"
  | "loadContentV2Topic"
  | "setContentV2MarketplaceState"
  | "applyContentV2MarketplaceAccess"
  | "loadContentV2Quiz"
  | "publishMarketplaceTopic"
  | "inspectContentSafety"
> & {
  saveNormalizedQuestions?(manifestPath: string, changes: import("./QuizNormalizeQuestions").NormalizedQuestionChange[]):
    ReturnType<import("./QuizNormalizeQuestions").SaveNormalizedQuestions>;
  /** With `onFailure`, a question that cannot be saved is reported there and the others are still saved. */
  saveQuizQuestions?(manifestPath: string, questions: QuizQuestionRecord[],
    onFailure?: import("../../domain/question-batch-save").QuestionSaveFailure): Promise<QuizQuestionRecord[]>;
  /** Adds an empty context question just before the given question (V3 competition quizzes). */
  createContextQuestion?(manifestPath: string, beforeQuestionNo: string): Promise<{
    contextId: string;
    questions: QuizQuestionRecord[];
    snapshot: RepositoryViewData;
  }>;
  loadTopicsOverview?(): Promise<RepositoryViewData>;
  loadTopicQuizzes?(topicId: string): Promise<QuizSummary[]>;
  forceSyncContentV2Quiz?(topicId: string, quizId: string): Promise<void>;
  saveContentV2Topic(topic: import("../../../../features/topics/domain/content-v2").ContentV2Topic): Promise<RepositoryViewData>;
  saveContentV2Quiz(topicId: string, quiz: import("../../../../features/topics/domain/content-v2").ContentV2Quiz): Promise<RepositoryViewData>;
};

export type ManagerPage =
  | { kind: "contests" }
  | { kind: "contest"; contest: string }
  | { kind: "quiz"; quiz: QuizSummary };
export type QuizDetailTab =
  "questions" | "review" | "dynamic" | "mismatches" | "checks" | "alphabets" | "dictionary" | "info" | "code";
export type ContestDetailTab =
  "info" | "quizzes" | "reviews" | "dictionaries" | "assets";

export interface QuestionListItem {
  number: string;
  /** "Question 22", or "Context A" for a context question. */
  label: string;
  /** "#22", or "A" for a context question. */
  marker: string;
  category: string;
  prompt: string;
  dynamic: boolean;
  aiGenerated: boolean;
  hasImages: boolean;
  reviewed: boolean;
  staticVerified: boolean;
  dynamicVerified: boolean;
  /** Left out of the sync: shown as ignored, never as reviewed, and not counted. */
  syncIgnored: boolean;
  dynamicValidationError?: string;
  status: string;
  record: QuizQuestionRecord;
}

function promptValue(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() ? value : undefined;
  if (Array.isArray(value))
    return value.filter((item) => typeof item === "string").join(" ").trim() || undefined;
  return undefined;
}

export function questionPrompt(value: unknown): string {
  return promptValue(value) ?? "Question content";
}

export function preferredQuestionPrompt(english: unknown, vietnamese: unknown): string {
  return promptValue(english) ?? questionPrompt(vietnamese);
}

export function comparableQuestion(record: QuizQuestionRecord | null): unknown {
  if (!record) return record;
  // Review status is persisted immediately by its own action. It is not part
  // of the editable question draft and must never enable Save/Discard.
  const {
    status: _reviewStatus,
    verified: _legacyVerified,
    advancedDynamic: recordAdvancedDynamic,
    ...question
  } = record;
  if (!recordAdvancedDynamic) return question;
  const {
    draftSourceTs: _derivedDraftSource,
    compiledJs: _derivedCompiledJs,
    quizBuilderApiVersion: _derivedQuizBuilderApiVersion,
    ...storedAdvancedDynamic
  } = recordAdvancedDynamic;
  // Monaco canonicalizes CRLF to LF when a model is created. Treat that as a
  // transport detail so merely opening a converted question cannot mark the
  // draft dirty after the editor reports its normalized value.
  const advancedDynamic = Object.fromEntries(
    Object.entries(storedAdvancedDynamic).map(([key, value]) => [
      key,
      typeof value === "string" ? value.replace(/\r\n?/g, "\n") : value,
    ]),
  );
  return { ...question, advancedDynamic };
}

export function questionDiff(before: QuizQuestionRecord, after: QuizQuestionRecord) {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const changedFields = keys.filter(
    (key) =>
      key !== "advancedDynamic" &&
      JSON.stringify(before[key]) !== JSON.stringify(after[key]),
  );
  const advancedKeys = [
    ...new Set([
      ...Object.keys(before.advancedDynamic ?? {}),
      ...Object.keys(after.advancedDynamic ?? {}),
    ]),
  ];
  const changedGeneratorFields = advancedKeys
    .filter(
      (key) =>
        key !== "draftSourceTs" &&
        JSON.stringify(before.advancedDynamic?.[key]) !==
          JSON.stringify(after.advancedDynamic?.[key]),
    )
    .map((key) => {
      const beforeValue = String(before.advancedDynamic?.[key] ?? "");
      const afterValue = String(after.advancedDynamic?.[key] ?? "");
      return {
        key,
        beforeLength: beforeValue.length,
        afterLength: afterValue.length,
        beforePreview: beforeValue.slice(0, 180),
        afterPreview: afterValue.slice(0, 180),
      };
    });
  const draftSourceChanged =
    before.advancedDynamic?.draftSourceTs !==
    after.advancedDynamic?.draftSourceTs;
  return { changedFields, changedGeneratorFields, draftSourceChanged };
}

export function quizReviewStatus(quiz: QuizSummary): {
  kind: "full" | "partial" | "none";
  label: string;
  reviewed: number;
  total: number;
} {
  const total = Math.max(0, quiz.questionCount ?? 0);
  const reviewed = Math.max(0, Math.min(quiz.reviewedQuestionCount, total));
  if (total > 0 && reviewed === total)
    return { kind: "full", label: "Fully reviewed", reviewed, total };
  if (reviewed > 0)
    return { kind: "partial", label: "Partially reviewed", reviewed, total };
  return { kind: "none", label: "Not reviewed", reviewed, total };
}

export function contentV2QuizReviewStatus(
  snapshot: RepositoryViewData,
  quiz: QuizSummary,
) {
  const questions = snapshot.contentV2.questions.filter(
    (question) =>
      question.topicId === quiz.contest && question.quizId === quiz.id && !question.syncIgnored,
  );
  const loadedReviewed = questions.filter(
    (question) => question.status === "reviewed",
  ).length;
  const { reviewed, total } = effectiveQuizReviewCounts(
    loadedReviewed, questions.length, quiz.reviewedQuestionCount ?? 0, quiz.questionCount ?? 0,
  );
  return {
    kind: total > 0 && reviewed === total
      ? "full" as const
      : reviewed > 0
        ? "partial" as const
        : "none" as const,
    label: `${reviewed}/${total}`,
    reviewed,
    total,
  };
}

export function contentV2TopicReviewCounts(snapshot: RepositoryViewData, topicId: string) {
  const questions = snapshot.contentV2.questions.filter(question => question.topicId === topicId && !question.syncIgnored);
  if (questions.length) return {
    reviewed: questions.filter(question => question.status === "reviewed").length,
    total: questions.length,
  };
  return snapshot.contentV2.quizzes.reduce((counts, quiz) => {
    if (quiz.topicId === topicId) {
      counts.reviewed += quiz.reviewedQuestionCount;
      counts.total += quiz.questionCount;
    }
    return counts;
  }, { reviewed: 0, total: 0 });
}

/** Prefer the loaded question list over a possibly stale repository summary. */
export function effectiveQuizReviewCounts(
  loadedReviewed: number,
  loadedTotal: number,
  summaryReviewed: number,
  summaryTotal: number,
): { reviewed: number; total: number } {
  const total = Math.max(0, loadedTotal > 0 ? loadedTotal : summaryTotal);
  const reviewed = loadedTotal > 0 ? loadedReviewed : summaryReviewed;
  return {
    reviewed: Math.max(0, Math.min(reviewed, total)),
    total,
  };
}


export function restoredPage(
  snapshot: RepositoryViewData,
  route?: string,
  routeMode: "legacy" | "topics" = "legacy",
  version: "v1" | "v2" = "v1",
  dataset: "v2" | "v3" = "v2",
): {
  page: ManagerPage;
  questionNo: string | null;
  questionTab: QuestionEditorTab;
  alphabetTab: AlphabetEditorTab;
  quizTab: QuizDetailTab;
  reviewQuestionNo: string | null;
  standaloneReview: boolean;
} {
  const rootRoute = routeMode === "topics" ? "/topics" : "/quizzes/contests";
  if (!route || (route !== rootRoute && !route.startsWith(`${rootRoute}/`)))
    return {
      page: { kind: "contests" },
      questionNo: null,
      questionTab: "static",
      alphabetTab: "info",
      quizTab: "questions",
      reviewQuestionNo: null,
      standaloneReview: false,
    };
  let url: URL;
  try {
    url = new URL(route, "app://getgo");
  } catch {
    url = new URL(rootRoute, "app://getgo");
  }
  const parts = url.pathname
    .split("/")
    .filter(Boolean)
    .map((part) => {
      try {
        return decodeURIComponent(part);
      } catch {
        return part;
      }
    });
  const contestIndex = routeMode === "topics" ? 1 : 2;
  const dynamicQuizMarker = dataset === "v3" && routeMode === "topics" ? quizMarkerIndex(parts) : -1;
  const markerIndex = dynamicQuizMarker >= 0 ? dynamicQuizMarker : contestIndex + 1;
  const quizIndex = markerIndex + 1;
  const questionMarkerIndex = contestIndex + 3;
  const questionIndex = contestIndex + 4;
  const isLegacyQuestionRoute = parts[questionMarkerIndex] === "questions"
    && Boolean(parts[questionIndex]);
  const canonicalQuestionIndex = quizIndex + 1;
  const isCanonicalQuestionRoute = version === "v2"
    && routeMode === "topics"
    && Boolean(parts[canonicalQuestionIndex])
    && parts.length === canonicalQuestionIndex + 1;
  const isQuestionRoute = isLegacyQuestionRoute || isCanonicalQuestionRoute;
  const isStandaloneReview = isCanonicalQuestionRoute
    || isLegacyQuestionRoute && parts[questionIndex + 1] === "review";
  const requestedQuestionTab = url.searchParams.get("tab");
  const questionTab: QuestionEditorTab = requestedQuestionTab === "dynamic"
    || requestedQuestionTab === "reference"
    ? requestedQuestionTab
    : "static";
  const alphabetTab: AlphabetEditorTab =
    url.searchParams.get("tab") === "related-words"
      ? "related-words"
      : url.searchParams.get("tab") === "resources"
        ? "resources"
        : "info";
  const rawRequestedQuizTab = isStandaloneReview
    ? "review"
    : isQuestionRoute ? null : url.searchParams.get("tab");
  // Hidden deprecated tabs resolve to the quiz's default tab, as if no tab were requested.
  const requestedQuizTab = rawRequestedQuizTab !== null && deprecatedQuizTabs.has(rawRequestedQuizTab)
    ? null : rawRequestedQuizTab;
  let quizTab: QuizDetailTab =
    (requestedQuizTab === "compare" || (dataset === "v3" && requestedQuizTab === "static"))
      ? "review"
      : requestedQuizTab === "info" || requestedQuizTab === "code" || requestedQuizTab === "review" || (dataset === "v3" && (requestedQuizTab === "dynamic" || requestedQuizTab === "mismatches" || requestedQuizTab === "checks"))
      ? requestedQuizTab
      : "questions";
  const requestedTopicPath = parts.slice(contestIndex, dynamicQuizMarker >= 0 ? dynamicQuizMarker : parts.length).join("/");
  // A group of quizzes is a topic too, and its route looks like that of a quiz.
  const group = dynamicQuizMarker >= 0
    ? snapshot.contentV2.topics?.find(topic => v3TopicRelativePath(topic.filePath) === parts.slice(contestIndex).join("/")) : undefined;
  const contest = snapshot.contests.find((item) => {
    if (group) return item.id === group.id;
    if (dataset !== "v3") return item.id === parts[contestIndex];
    const topic = snapshot.contentV2.topics?.find(candidate => candidate.id === item.id);
    return topic ? v3TopicRelativePath(topic.filePath) === requestedTopicPath : item.id === requestedTopicPath;
  });
  if (!contest)
    return {
      page: { kind: "contests" },
      questionNo: null,
      questionTab,
      alphabetTab,
      quizTab,
      reviewQuestionNo: null,
      standaloneReview: false,
    };
  if (group || parts[markerIndex] !== "quizzes" || !parts[quizIndex])
    return {
      page: { kind: "contest", contest: contest.id },
      questionNo: null,
      questionTab,
      alphabetTab,
      quizTab,
      reviewQuestionNo: null,
      standaloneReview: false,
    };
  const quiz = snapshot.quizzes.find(
    (item) => item.contest === contest.id && item.id === parts[quizIndex],
  );
  if (!quiz)
    return {
      page: { kind: "contest", contest: contest.id },
      questionNo: null,
      questionTab,
      alphabetTab,
      quizTab,
      reviewQuestionNo: null,
      standaloneReview: false,
    };
  if (dataset === "v3" && quiz.type === "contest" && !isQuestionRoute
    && (!url.searchParams.has("tab") || rawRequestedQuizTab !== requestedQuizTab))
    quizTab = rememberedQuizTab() ?? quizTab;
  if (quizTab !== "info" && quizTab !== "code" && quizTab !== "review" && quizTab !== "dynamic" && quizTab !== "mismatches" && quizTab !== "checks")
    quizTab = quiz.type === "alphabet" ? "alphabets" : "questions";
  if (dataset === "v3" && quiz.type === "contest" && quizTab === "questions")
    quizTab = "review";
  if ((quizTab === "review" || quizTab === "dynamic" || quizTab === "mismatches" || quizTab === "checks") && quiz.type !== "contest")
    quizTab = "questions";
  const requestedQuestionNo = isCanonicalQuestionRoute
    ? parts[canonicalQuestionIndex]
    : isLegacyQuestionRoute ? parts[questionIndex] : null;
  const v2Question = requestedQuestionNo
    ? snapshot.contentV2.questions.find(
        (item) =>
          item.topicId === contest.id &&
          item.quizId === quiz.id &&
          item.id === requestedQuestionNo,
      )
    : null;
  // The V2 contest question detail is the three-panel review route. The old
  // tabbed question editor URL remains a V1/non-contest compatibility path.
  const canonicalV2QuestionDetail = version === "v2"
    && quiz.type === "contest"
    && isQuestionRoute;
  const questionDetailNumber = v2Question
    ? String(v2Question.order + 1)
    : requestedQuestionNo;
  return {
    page: { kind: "quiz", quiz },
    questionNo: isStandaloneReview || canonicalV2QuestionDetail
      ? null
      : questionDetailNumber,
    questionTab,
    alphabetTab,
    quizTab: canonicalV2QuestionDetail ? "review" : quizTab,
    reviewQuestionNo: isStandaloneReview || canonicalV2QuestionDetail
      ? questionDetailNumber
      : quizTab === "review" || quizTab === "dynamic" || quizTab === "checks" ? url.searchParams.get("question") : null,
    standaloneReview: isStandaloneReview || canonicalV2QuestionDetail,
  };
}
