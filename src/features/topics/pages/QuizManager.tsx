import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { findQuestionIndexByRouteKey, questionRouteKey } from "../domain/shared-context";
import { decodeRoutePath } from "../domain/content-manager-route";
import type {
  AiMigrationJob,
  AlphabetDictionary,
  KidLearningDictionary,
  ContestQuizQuestionRecord,
  ContestSummary,
  QuizAiMigrationJob,
  QuizMigrationResult,
  QuizQuestionRecord,
  QuizSummary,
} from "../../../shared/domain/models";
import { isCurrentQuestionDraftChange } from "../../../features/quiz-editor/domain/question-draft";
import { formattedQuestionForCodeOnlyChange } from "../../../features/quiz-editor/domain/question-dynamics";
import { useToast } from "../../../shared/ui/Toast";
import { PageLoading } from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import type { QuestionEditorTab } from "../../quiz-editor/components/QuestionEditorTabs";
import type { AlphabetEditorTab } from "../../quiz-editor/components/AlphabetLetterEditor";
import {
  comparableQuestion,
  questionDiff,
  restoredPage,
  type ContestDetailTab,
  type ManagerPage,
  type QuizDetailTab,
  type QuizManagerProps,
} from "./quiz-manager/shared";
import { renderQuizPage } from "./quiz-manager/QuizPage";
import { renderManagerPage } from "./quiz-manager/ManagerPage";
import { useQuizMigrationActions } from "./quiz-manager/useQuizMigrationActions";
import { useTopicListFilters } from "./quiz-manager/useTopicListFilters";
import { useTopicsOverviewRefresh } from "./quiz-manager/useTopicsOverviewRefresh";
import { marketplaceSyncPlan } from "../domain/marketplace-sync-plan";
import { v3ContentRoute, v3TopicRelativePath } from "../domain/content-v3-folders";
import {
  loadRecentActivity,
  orderByRecent,
  quizActivityKey,
  recordRecentActivity,
  saveRecentActivity,
} from "../domain/recent-activity";

import { v3TopicFolder } from "../domain/content-v3-folders";
import { rememberedQuizTab, useRememberQuizTab } from "./quiz-manager/quiz-tab-preference";

export type { QuizManagerApi } from "./quiz-manager/shared";
/** The route's query when it opens a folder page's Coverage tab, else nothing. */
function folderCoverageSearch(route: string | undefined): string {
  try {
    const url = new URL(route ?? "", "app://getgo");
    return url.searchParams.get("tab") === "coverage" ? url.search : "";
  } catch { return ""; }
}

export function QuizManager({
  locale,
  speechSettings,
  snapshot,
  initialRoute,
  onSnapshotChange,
  onRouteChange,
  onOpenJobs,
  onBackActionChange,
  onSpeechSettingsChange,
  api,
  routeMode = "legacy",
  version = "v1",
  dataset = "v2",
}: QuizManagerProps) {
  const managerApi = api ?? window.getgo;
  const toast = useToast();
  const marketplaceCopy = (locale === "vi" ? vi : en).marketplaceManager;
  const quizPublishCopy = (locale === "vi" ? vi : en).quizPublish;
  const [restored] = useState(() =>
    restoredPage(snapshot, initialRoute, routeMode, version, dataset),
  );
  const rootRoute = routeMode === "topics" ? "/topics" : "/quizzes/contests";
  const contestRoute = (contestId: string) => {
    if (dataset === "v3") {
      const topic = snapshot.contentV2.topics.find(item => item.id === contestId);
      if (topic) return v3ContentRoute(rootRoute, v3TopicRelativePath(topic.filePath));
    }
    return `${rootRoute}/${encodeURIComponent(contestId)}`;
  };
  const quizRoute = (contestId: string, quizId: string) =>
    `${contestRoute(contestId)}/quizzes/${encodeURIComponent(quizId)}`;
  const [page, setPage] = useState<ManagerPage>(restored.page);
  const loadingTopicsOverview = useTopicsOverviewRefresh(
    page.kind,
    routeMode,
    api?.loadTopicsOverview,
    toast,
    marketplaceCopy.loadTopicsFailed,
  );
  const [recentActivity, setRecentActivity] = useState(loadRecentActivity);
  const loadedTopicRef = useRef<string | null>(null);
  useEffect(() => {
    // Leaving the topic page forgets it: the folder overview refresh replaces the snapshot's quizzes, so coming
    // back to the same topic must load its quizzes again or its table stays on skeleton rows forever.
    if (page.kind !== "contest") loadedTopicRef.current = null;
    if (routeMode !== "topics" || page.kind !== "contest" || !api?.loadTopicQuizzes)
      return;
    if (loadedTopicRef.current === page.contest) return;
    loadedTopicRef.current = page.contest;
    void api.loadTopicQuizzes(page.contest).catch(() => {
      loadedTopicRef.current = null;
    });
  }, [api, page, routeMode]);
  const [topicSearchQuery, setTopicSearchQuery] = useState("");
  const [quizSearchQuery, setQuizSearchQuery] = useState("");
  const [sourceLoading, setSourceLoading] = useState(false);
  const [settledQuestionSource, setSettledQuestionSource] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savingVerification, setSavingVerification] = useState(false);
  const [questionOperation, setQuestionOperation] = useState<
    "save" | "reset" | null
  >(null);
  const [buttonAction, setButtonAction] = useState<string | null>(null);
  const [quizInfoDirty, setQuizInfoDirty] = useState(false);
  const [sharedCodeDrawerOpen, setSharedCodeDrawerOpen] = useState(false);
  const [topicInfoDirty, setTopicInfoDirty] = useState(false);
  const [topicEditorLanguage, setTopicEditorLanguage] = useState<"en" | "vi">("en");
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [contestDialog, setContestDialog] = useState<
    ContestSummary | "create" | null
  >(null);
  const [quizDialog, setQuizDialog] = useState<QuizSummary | "create" | "pdf-create" | null>(
    null,
  );
  const [moveTopicDialogOpen, setMoveTopicDialogOpen] = useState(false);
  const [folderInfoDialogOpen, setFolderInfoDialogOpen] = useState(false);
  const [contestTab, setContestTab] = useState<ContestDetailTab>(() => {
    if (routeMode !== "topics" || !initialRoute) return "quizzes";
    try {
      const tab = new URL(initialRoute, "app://getgo").searchParams.get("tab");
      return tab === "info" ||
        tab === "reviews" ||
        tab === "dictionaries" ||
        tab === "assets"
        ? tab
        : tab === "marketplace" ? "info" : "quizzes";
    } catch {
      return "quizzes";
    }
  });
  const [quizTab, setQuizTab] = useState<QuizDetailTab>(restored.quizTab);
  const [dynamicReviewBusy, setDynamicReviewBusy] = useState(false);
  const [dynamicReviewDirty, setDynamicReviewDirty] = useState(false);
  const lastQuizLocation = useRef(initialRoute);
  const singleQuestionTab = quizTab === "review" || quizTab === "dynamic" || quizTab === "checks";
  const [standaloneReview, setStandaloneReview] = useState(restored.standaloneReview);
  const [selectedQuestion, setSelectedQuestion] = useState<number | null>(null);
  const [compareQuestionIndex, setCompareQuestionIndex] = useState(0);
  const [reviewQuestionInRoute, setReviewQuestionInRoute] = useState(Boolean(restored.reviewQuestionNo));
  const selectCompareQuestion = useCallback((index: number) => {
    setReviewQuestionInRoute(true);
    setCompareQuestionIndex(index);
  }, []);
  const compareQuizKey = page.kind === "quiz" ? page.quiz.key : null;
  useEffect(() => setCompareQuestionIndex(0), [compareQuizKey]);
  const [questionRecords, setQuestionRecords] = useState<QuizQuestionRecord[]>(
    [],
  );
  useEffect(() => {
    if (page.kind !== "quiz" || !singleQuestionTab || !questionRecords.length) return;
    let requestedQuestionNo: string | null = null;
    try {
      const route = new URL(initialRoute ?? "", "app://getgo");
      if (["review", "static", "dynamic", "checks"].includes(route.searchParams.get("tab") ?? ""))
        requestedQuestionNo = route.searchParams.get("question");
    } catch {
      requestedQuestionNo = restored.reviewQuestionNo;
    }
    if (!requestedQuestionNo) return;
    const quiz = page.quiz;
    const index = findQuestionIndexByRouteKey(questionRecords, requestedQuestionNo,
      snapshot.contentV2.questions.filter(item => item.topicId === quiz.contest && item.quizId === quiz.id));
    if (index >= 0)
      setCompareQuestionIndex((current) => current === index ? current : index);
  }, [compareQuizKey, initialRoute, questionRecords, singleQuestionTab, restored.reviewQuestionNo, snapshot.contentV2.questions]);
  const [alphabetDictionary, setAlphabetDictionary] = useState<AlphabetDictionary>({ schemaVersion: 1, words: [] });
  const [topicDictionary, setTopicDictionary] = useState<KidLearningDictionary>({ schemaVersion: 2, entries: [] });
  const [topicResourceError, setTopicResourceError] = useState<string | null>(null);
  const [questionOrder, setQuestionOrder] = useState<string[] | null>(null);
  const [previewQuestion, setPreviewQuestion] =
    useState<ContestQuizQuestionRecord | null>(null);
  const [questionDraftRecord, setQuestionDraftRecord] =
    useState<QuizQuestionRecord | null>(null);
  const [pendingQuestionNo, setPendingQuestionNo] = useState(
    restored.questionNo,
  );
  useRememberQuizTab(quizTab,
    dataset === "v3" && page.kind === "quiz" && page.quiz.type === "contest" && !standaloneReview && !pendingQuestionNo);
  const [questionEditorTab, setQuestionEditorTab] = useState<QuestionEditorTab>(
    restored.questionTab,
  );
  const [alphabetEditorTab, setAlphabetEditorTab] = useState<AlphabetEditorTab>(
    restored.alphabetTab,
  );
  const [migrationResults, setMigrationResults] = useState<{
    result: QuizMigrationResult;
    attempted: number;
  } | null>(null);
  const [migrationJobs, setMigrationJobs] = useState<AiMigrationJob[]>([]);
  const lastSavedQuestion = useRef<QuizQuestionRecord | null>(null);
  const previousSaveButtonState = useRef<{
    enabled: boolean;
    questionNo: string | null;
  } | null>(null);
  const lastAutomaticFormatSaveAttempt = useRef<string | null>(null);
  const storedQuestion =
    selectedQuestion === null
      ? null
      : (questionRecords[selectedQuestion] ?? null);
  const draftMatchesSelection = Boolean(
    storedQuestion &&
    questionDraftRecord &&
    String(storedQuestion.question_no) ===
      String(questionDraftRecord.question_no),
  );
  const saveButtonDirty = Boolean(
    draftMatchesSelection &&
    JSON.stringify(comparableQuestion(questionDraftRecord)) !==
      JSON.stringify(comparableQuestion(storedQuestion)),
  );
  const saveButtonEnabled = saveButtonDirty && !saving && !savingVerification;
  const updateQuestionDraft = useCallback(
    (originQuestionNo: string, next: QuizQuestionRecord) => {
      setQuestionDraftRecord((current) => {
        const currentQuestionNo = current ? String(current.question_no) : null;
        const nextQuestionNo = String(next.question_no);
        if (
          !isCurrentQuestionDraftChange(
            originQuestionNo,
            currentQuestionNo,
            nextQuestionNo,
          )
        ) {
          console.warn(
            "[GetGo Tools][Question draft][stale editor change rejected]",
            {
              originQuestionNo,
              currentQuestionNo,
              nextQuestionNo,
              reason:
                currentQuestionNo !== originQuestionNo
                  ? "The editor callback belongs to a question that is no longer open."
                  : "The editor callback returned a record for a different question.",
            },
          );
          return current;
        }
        return next;
      });
    },
    [],
  );
  useEffect(() => {
    const questionNo = questionDraftRecord
      ? String(questionDraftRecord.question_no)
      : null;
    const previous = previousSaveButtonState.current;
    if (
      previous?.enabled === saveButtonEnabled &&
      previous.questionNo === questionNo
    )
      return;
    const diff =
      storedQuestion && questionDraftRecord
        ? questionDiff(storedQuestion, questionDraftRecord)
        : null;
    const reasons =
      !storedQuestion || !questionDraftRecord
        ? ["No question draft and stored question are both available."]
        : [
            !draftMatchesSelection
              ? "The selected question and draft identities differ during navigation; dirty state is suppressed."
              : saveButtonDirty
                ? "The editable draft differs from the stored question."
                : "The editable draft matches the stored question.",
            saving ? "A question save/reset operation is in progress." : null,
            savingVerification ? "A verification update is in progress." : null,
            diff?.draftSourceChanged
              ? "draftSourceTs differs, but it is derived and intentionally ignored by the dirty check."
              : null,
          ].filter((reason): reason is string => Boolean(reason));
    console.info("[GetGo Tools][Question save button][state changed]", {
      questionNo,
      previousEnabled: previous?.enabled ?? null,
      enabled: saveButtonEnabled,
      dirty: saveButtonDirty,
      saving,
      savingVerification,
      reasons,
      differences: diff,
    });
    previousSaveButtonState.current = {
      enabled: saveButtonEnabled,
      questionNo,
    };
  }, [
    questionDraftRecord,
    saveButtonDirty,
    saveButtonEnabled,
    saving,
    savingVerification,
    storedQuestion,
  ]);
  useEffect(() => {
    let active = true;
    let previousJobs = "[]";
    const load = async () => {
      try {
        const next = await managerApi.getAiMigrationJobs();
        if (!active) return;
        const signature = JSON.stringify(next.jobs);
        if (signature === previousJobs) return;
        previousJobs = signature;
        if (import.meta.env.DEV)
          console.info(`[GetGo Tools][Question review] migration jobs changed ${JSON.stringify({ jobs: next.jobs.length })}`);
        setMigrationJobs(next.jobs);
      } catch (cause) {
        console.error("[GetGo Tools][Quiz migration status]", cause);
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const saved = lastSavedQuestion.current;
    if (
      !saved ||
      !questionDraftRecord ||
      String(saved.question_no) !== String(questionDraftRecord.question_no)
    )
      return;
    const diff = questionDiff(saved, questionDraftRecord);
    if (!diff.changedFields.length && !diff.changedGeneratorFields.length)
      return;
    console.info("[GetGo Tools][Question save][post-save dirty state]", {
      questionNo: saved.question_no,
      ...diff,
    });
  }, [questionDraftRecord]);

  useEffect(() => {
    if (
      page.kind !== "quiz" ||
      !storedQuestion ||
      !questionDraftRecord ||
      !draftMatchesSelection ||
      !saveButtonDirty ||
      saving ||
      savingVerification
    )
      return;
    const attemptKey = `${page.quiz.key}\u0000${JSON.stringify(
      comparableQuestion(questionDraftRecord),
    )}`;
    if (lastAutomaticFormatSaveAttempt.current === attemptKey) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        const formattedQuestion = await formattedQuestionForCodeOnlyChange(
          storedQuestion,
          questionDraftRecord,
        );
        if (cancelled || !formattedQuestion) return;
        lastAutomaticFormatSaveAttempt.current = attemptKey;
        setSaving(true);
        setQuestionOperation("save");
        setSourceError(null);
        try {
          console.info("[GetGo Tools][Question format][automatic save]", {
            questionNo: formattedQuestion.question_no,
            formattingChanges: questionDiff(storedQuestion, formattedQuestion),
          });
          const savedQuestion = await managerApi.saveQuizQuestion(
            page.quiz.manifestPath,
            formattedQuestion,
          );
          lastSavedQuestion.current = savedQuestion;
          setQuestionRecords((current) =>
            current.map((item) =>
              String(item.question_no) === String(savedQuestion.question_no)
                ? savedQuestion
                : item,
            ),
          );
          setQuestionDraftRecord((current) =>
            current &&
            String(current.question_no) === String(savedQuestion.question_no)
              ? savedQuestion
              : current,
          );
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : String(cause);
          setSourceError(message);
          toast.show({
            title: "Could not save formatted question",
            description: message,
            variant: "error",
          });
        } finally {
          setSaving(false);
          setQuestionOperation(null);
        }
      })();
    }, 75);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    draftMatchesSelection,
    managerApi,
    page,
    questionDraftRecord,
    saveButtonDirty,
    saving,
    savingVerification,
    storedQuestion,
    toast,
  ]);

  const requestedV3Path = dataset === "v3" ? (() => {
    const pathname = new URL(initialRoute ?? rootRoute, "app://getgo").pathname;
    // The route encodes each folder name ("National%20Round"); the snapshot's paths are plain ("National Round").
    const encoded = pathname.replace(/^\/topics\/?/, "").replace(/^folders\//, "").split("/quizzes/")[0];
    return decodeRoutePath(encoded);
  })() : undefined;
  const folderRoute = (folder: string) => `${rootRoute}/${folder.split("/").filter(Boolean).map(encodeURIComponent).join("/")}`;
  const topicId = page.kind === "contest" ? page.contest : page.kind === "quiz" ? page.quiz.contest : undefined;
  const selectedTopicFolder = topicId && dataset === "v3"
    ? snapshot.contentV2.topics.find(topic => topic.id === topicId)
    : undefined;
  const parentFolder = selectedTopicFolder ? v3TopicFolder(selectedTopicFolder.filePath) : undefined;
  const topicRelativePath = selectedTopicFolder ? v3TopicRelativePath(selectedTopicFolder.filePath) : undefined;

  const contests = useMemo(() => {
    return snapshot.contests.map((contest) => ({
      ...contest,
      quizzes: snapshot.quizzes.filter((quiz) => quiz.contest === contest.id),
    }));
  }, [snapshot]);
  const syncPlan = useMemo(() => marketplaceSyncPlan(snapshot.contentV2.topics, snapshot.contentV2.quizzes), [snapshot.contentV2.quizzes, snapshot.contentV2.topics]);
  const selectedContest =
    page.kind === "contest"
      ? contests.find((item) => item.id === page.contest)
      : null;
  const {
    topicGradeOptions,
    topicGrades,
    topicMatches,
    setTopicGrades,
  } = useTopicListFilters(snapshot.contentV2.topics, locale);
  const visibleContests = useMemo(() => {
    const query = topicSearchQuery.trim().toLocaleLowerCase();
    const filtered = contests.filter(
      (contest) => (routeMode !== "topics" || topicMatches(contest.id))
        && `${contest.id} ${contest.title} ${contest.description ?? ""}`.toLocaleLowerCase().includes(query),
    );
    return routeMode === "topics"
      ? orderByRecent(filtered, recentActivity.topics, (contest) => contest.id)
      : filtered;
  }, [contests, recentActivity.topics, routeMode, topicMatches, topicSearchQuery]);
  const visibleQuizzes = useMemo(() => {
    const query = quizSearchQuery.trim().toLocaleLowerCase();
    const filtered = (selectedContest?.quizzes ?? []).filter(quiz =>
      `${quiz.id} ${quiz.title} ${quiz.legacyId ?? ""} ${quiz.grade ?? ""} ${quiz.round ?? ""} ${quiz.year ?? ""}`.toLocaleLowerCase().includes(query),
    );
    return routeMode === "topics"
      ? orderByRecent(
          filtered,
          recentActivity.quizzes,
          (quiz) => quizActivityKey(quiz.contest, quiz.id),
        )
      : filtered;
  }, [quizSearchQuery, recentActivity.quizzes, routeMode, selectedContest]);
  const activeQuestionNo = page.kind === "quiz"
    ? selectedQuestion === null
      ? pendingQuestionNo
      : questionRecords[selectedQuestion]?.question_no
    : undefined;
  useEffect(() => {
    if (routeMode !== "topics" || page.kind === "contests") return;
    const target = page.kind === "contest"
      ? { topicId: page.contest }
      : {
          topicId: page.quiz.contest,
          quizId: page.quiz.id,
          ...(activeQuestionNo !== null && activeQuestionNo !== undefined
            ? { questionNo: activeQuestionNo }
            : {}),
        };
    setRecentActivity((current) => {
      const next = recordRecentActivity(current, target);
      saveRecentActivity(next);
      return next;
    });
  }, [
    activeQuestionNo,
    page.kind,
    page.kind === "contest" ? page.contest : null,
    page.kind === "quiz" ? page.quiz.contest : null,
    page.kind === "quiz" ? page.quiz.id : null,
    routeMode,
  ]);
  const migrationForQuiz = (quiz: QuizSummary): QuizAiMigrationJob | null =>
    migrationJobs.find(
      (job) => job.contestId === quiz.contest && job.quizId === quiz.id,
    ) ??
    quiz.aiMigrationJob ??
    null;
  const legacyQuizCount =
    selectedContest?.quizzes.filter(
      (quiz) => quiz.questionStorageVersion === "legacy",
    ).length ?? 0;
  const allLegacyQuizCount = snapshot.quizzes.filter(
    (quiz) => quiz.questionStorageVersion === "legacy",
  ).length;

  useEffect(() => {
    const locationChanged = lastQuizLocation.current !== initialRoute;
    lastQuizLocation.current = initialRoute;
    const incoming = dataset === "v3" && locationChanged
      ? restoredPage(snapshot, initialRoute, routeMode, version, dataset)
      : null;
    if (incoming?.page.kind === "contests" && page.kind !== "contests") {
      setPage(incoming.page);
      return;
    }
    if (incoming?.page.kind === "contest"
      && (page.kind !== "contest" || page.contest !== incoming.page.contest)) {
      setPage(incoming.page);
      return;
    }
    if (incoming?.page.kind === "quiz"
      && (page.kind !== "quiz" || page.quiz.key !== incoming.page.quiz.key)) {
      setReviewQuestionInRoute(Boolean(incoming.reviewQuestionNo));
      setQuizTab(incoming.quizTab);
      setStandaloneReview(incoming.standaloneReview);
      setPendingQuestionNo(incoming.questionNo);
      setQuestionEditorTab(incoming.questionTab);
      setAlphabetEditorTab(incoming.alphabetTab);
      setPage(incoming.page);
      return;
    }
    if (incoming && page.kind === "quiz") {
      if (incoming.page.kind === "quiz" && incoming.page.quiz.key === page.quiz.key) {
        if (incoming.page.quiz.manifestPath !== page.quiz.manifestPath)
          setPage(incoming.page);
        const index = incoming.reviewQuestionNo
          ? findQuestionIndexByRouteKey(questionRecords, incoming.reviewQuestionNo, snapshot.contentV2.questions
            .filter(item => item.topicId === page.quiz.contest && item.quizId === page.quiz.id)) : -1;
        const selectionChanged = index >= 0 && index !== compareQuestionIndex;
        setReviewQuestionInRoute(Boolean(incoming.reviewQuestionNo));
        if (incoming.quizTab !== quizTab) setQuizTab(incoming.quizTab);
        if (incoming.standaloneReview !== standaloneReview) setStandaloneReview(incoming.standaloneReview);
        if (selectionChanged) setCompareQuestionIndex(index);
        return;
      }
    }
    if (page.kind === "contests") {
      if (dataset !== "v3") onRouteChange(rootRoute);
      if (pendingQuestionNo) setPendingQuestionNo(null);
    }
    if (page.kind === "contest") {
      // A Content V3 folder or level page keeps its Coverage tab (and the cell open in it): ?tab=coverage&year=…
      const coverageView = dataset === "v3" && contestTab === "quizzes" ? folderCoverageSearch(initialRoute) : "";
      onRouteChange(
        `${contestRoute(page.contest)}${routeMode === "topics" && contestTab !== "quizzes" ? `?tab=${contestTab}` : coverageView}`,
      );
      if (pendingQuestionNo) setPendingQuestionNo(null);
    }
    if (page.kind === "quiz") {
      if (singleQuestionTab && restored.reviewQuestionNo && !questionRecords.length)
        return;
      const reviewQuestion = singleQuestionTab
        && reviewQuestionInRoute ? questionRecords[compareQuestionIndex]?.question_no
        : undefined;
      const reviewQuestionRouteId = reviewQuestion === undefined
        ? undefined
        : snapshot.contentV2.questions.find((item) =>
            item.topicId === page.quiz.contest
            && item.quizId === page.quiz.id
            && item.order + 1 === Number(reviewQuestion)
          )?.id ?? String(reviewQuestion);
      onRouteChange(
        `${quizRoute(page.quiz.contest, page.quiz.id)}${pendingQuestionNo
          ? `/questions/${encodeURIComponent(pendingQuestionNo)}?tab=${page.quiz.type === "alphabet" ? alphabetEditorTab : questionEditorTab}`
          : standaloneReview && reviewQuestionRouteId !== undefined
            ? `/${encodeURIComponent(reviewQuestionRouteId)}`
          : `?tab=${dataset === "v3" && quizTab === "review" ? "static" : quizTab}${reviewQuestion !== undefined ? `&question=${encodeURIComponent(questionRouteKey(questionRecords[compareQuestionIndex], questionRecords))}` : ""}`}`,
      );
    }
  }, [
    alphabetEditorTab,
    dataset,
    initialRoute,
    onRouteChange,
    page,
    pendingQuestionNo,
    questionEditorTab,
    quizTab,
    contestTab,
    compareQuestionIndex,
    questionRecords,
    reviewQuestionInRoute,
    standaloneReview,
  ]);

  useEffect(() => {
    if (page.kind !== "quiz") return;
    let active = true;
    const manifestPath = page.quiz.manifestPath;
    setSourceLoading(true);
    setSettledQuestionSource(null);
    setSourceError(null);
    Promise.all([
      managerApi.loadQuizQuestions(manifestPath),
      page.quiz.type === "alphabet"
        ? managerApi.loadAlphabetDictionary(page.quiz.manifestPath)
        : Promise.resolve<AlphabetDictionary>({ schemaVersion: 1, words: [] }),
    ])
      .then(([records, dictionary]) => {
        if (!active) return;
        if (singleQuestionTab && restored.reviewQuestionNo) {
          const reviewIndex = records.findIndex(
            (record) => String(record.question_no) === restored.reviewQuestionNo,
          );
          if (reviewIndex >= 0) setCompareQuestionIndex(reviewIndex);
        }
        setQuestionRecords(records);
        setAlphabetDictionary(dictionary);
        setQuestionOrder(null);
        if (pendingQuestionNo) {
          const index = records.findIndex(
            (record) => String(record.question_no) === pendingQuestionNo,
          );
          if (index >= 0) {
            setSelectedQuestion(index);
            setQuestionDraftRecord(structuredClone(records[index]));
          } else setPendingQuestionNo(null);
        }
      })
      .catch((cause) => {
        if (active)
          setSourceError(
            cause instanceof Error ? cause.message : String(cause),
          );
      })
      .finally(() => {
        if (active) {
          setSettledQuestionSource(manifestPath);
          setSourceLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [
    page.kind,
    page.kind === "quiz" ? page.quiz.manifestPath : null,
    page.kind === "quiz" ? page.quiz.type : null,
  ]);

  useEffect(() => {
    if (page.kind !== "contest" || contestTab !== "dictionaries") return;
    const topic = snapshot.contentV2.topics.find(
      (item) => item.id === page.contest,
    );
    if (topic?.type !== "kid-learning") return;
    let active = true;
    setTopicResourceError(null);
    void window.getgo
      .loadContentV2TopicDictionary(topic.id)
      .then((dictionary) => {
        if (active) setTopicDictionary(dictionary);
      })
      .catch((cause) => {
        if (active)
          setTopicResourceError(
            cause instanceof Error ? cause.message : String(cause),
          );
      });
    return () => {
      active = false;
    };
  }, [contestTab, page, snapshot.contentV2.topics]);

  const backToQuestions = useCallback(() => {
    setSharedCodeDrawerOpen(false);
    setSelectedQuestion(null);
    setPendingQuestionNo(null);
    setQuestionDraftRecord(null);
  }, []);

  const backFromStandaloneReview = useCallback(() => {
    setStandaloneReview(false);
    setQuizTab(dataset === "v3" ? "review" : "questions");
  }, [dataset]);

  const openQuiz = useCallback((quiz: QuizSummary) => {
    setSharedCodeDrawerOpen(false);
    setSelectedQuestion(null);
    setPendingQuestionNo(null);
    setQuestionDraftRecord(null);
    setPreviewQuestion(null);
    setQuestionOrder(null);
    setQuestionRecords([]);
    setSourceError(null);
    setQuizTab(quiz.type === "contest" ? (dataset === "v3" ? rememberedQuizTab() : undefined) ?? "review" : quiz.type === "alphabet" ? "alphabets" : "questions");
    setStandaloneReview(false);
    setPage({ kind: "quiz", quiz });
  }, [dataset]);
  const goBack = useCallback(() => {
    console.info("[GetGo Tools][Quiz navigation] page fallback", {
      dataset,
      page: page.kind,
      contest: page.kind === "contest" ? page.contest : page.kind === "quiz" ? page.quiz.contest : null,
      quiz: page.kind === "quiz" ? page.quiz.id : null,
      requestedV3Path,
      topicRelativePath,
    });
    setSharedCodeDrawerOpen(false);
    if (page.kind === "quiz") {
      setContestTab("quizzes");
      setPage({ kind: "contest", contest: page.quiz.contest });
    } else {
      if (dataset === "v3") {
        const currentPath = topicRelativePath ?? requestedV3Path ?? "";
        const parentPath = currentPath.split("/").filter(Boolean).slice(0, -1).join("/");
        onRouteChange(parentPath ? `${rootRoute}/${parentPath.split("/").map(encodeURIComponent).join("/")}` : rootRoute);
      }
      setPage({ kind: "contests" });
    }
  }, [dataset, onRouteChange, page, requestedV3Path, rootRoute, topicRelativePath]);

  useEffect(() => {
    const action =
      page.kind === "contests"
        ? requestedV3Path ? goBack : null
        : page.kind === "quiz" && selectedQuestion !== null ? backToQuestions
        : page.kind === "quiz" && standaloneReview ? backFromStandaloneReview
          : goBack;
    console.info("[GetGo Tools][Quiz navigation] register back action", {
      dataset,
      page: page.kind,
      requestedV3Path,
      selectedQuestion,
      standaloneReview,
      action: action === backToQuestions ? "questions" : action === backFromStandaloneReview ? "review" : action ? "page-fallback" : "none",
    });
    onBackActionChange(action);
    return () => onBackActionChange(null);
  }, [
    backFromStandaloneReview,
    backToQuestions,
    goBack,
    onBackActionChange,
    page.kind,
    requestedV3Path,
    selectedQuestion,
    standaloneReview,
  ]);

  const { runButtonAction, migrateLegacyQuizzes, migrateAllLegacyQuizzes } =
    useQuizMigrationActions({
      allLegacyQuizCount,
      buttonAction,
      contests,
      legacyQuizCount,
      managerApi,
      onSnapshotChange,
      selectedContest,
      setButtonAction,
      setMigrationResults,
      snapshot,
      toast,
    });

  if (loadingTopicsOverview)
    return <PageLoading label={marketplaceCopy.loadingTopics} />;

  if (page.kind === "quiz")
    return renderQuizPage({
      alphabetDictionary,
      alphabetEditorTab,
      backToQuestions,
      buttonAction,
      compareQuestionIndex,
      questionInRoute: reviewQuestionInRoute,
      contestRoute,
      parentFolder,
      openTopicList: (folder?: string) => {
        if (dataset === "v3") onRouteChange(folder ? folderRoute(folder) : rootRoute);
        setPage({ kind: "contests" });
      },
      draftMatchesSelection,
      goBack,
      lastSavedQuestion,
      locale,
      managerApi,
      onRouteChange,
      onOpenJobs,
      onSnapshotChange,
      onSpeechSettingsChange,
      page,
      previewQuestion,
      questionDraftRecord,
      questionEditorTab,
      questionOperation,
      questionOrder,
      questionRecords,
      quizInfoDirty,
      quizDialog,
      quizPublishCopy,
      quizTab,
      dynamicReviewBusy,
      setDynamicReviewBusy,
      dynamicReviewDirty,
      setDynamicReviewDirty,
      moveTopicDialogOpen,
      setMoveTopicDialogOpen,
      routeMode,
      rootRoute,
      version,
      dataset,
      runButtonAction,
      saving,
      savingVerification,
      selectedQuestion,
      sharedCodeDrawerOpen,
      standaloneReview,
      setAlphabetEditorTab,
      setCompareQuestionIndex: selectCompareQuestion,
      setPage,
      setPendingQuestionNo,
      setPreviewQuestion,
      setQuestionDraftRecord,
      setQuestionEditorTab,
      setQuestionOperation,
      setQuestionOrder,
      setQuestionRecords,
      setQuizInfoDirty,
      setQuizDialog,
      setQuizTab,
      setSaving,
      setSavingVerification,
      setSelectedQuestion,
      setSharedCodeDrawerOpen,
      setStandaloneReview,
      setSourceError,
      snapshot,
      sourceError,
      sourceLoading: sourceLoading || settledQuestionSource !== page.quiz.manifestPath,
      speechSettings,
      toast,
      updateQuestionDraft,
    });

  return renderManagerPage({
    version,
    initialRoute,
    dataset,
    requestedV3Path,
    parentFolder,
    topicRelativePath,
    folderRoute,
    allLegacyQuizCount,
    buttonAction,
    contestDialog,
    contestRoute,
    contestTab,
    contests,
    legacyQuizCount,
    locale,
    managerApi,
    migrateAllLegacyQuizzes,
    migrateLegacyQuizzes,
    migrationForQuiz,
    migrationResults,
    moveTopicDialogOpen,
    folderInfoDialogOpen,
    recentActivity,
    openQuiz,
    onOpenJobs,
    onRouteChange,
    onSnapshotChange,
    page,
    topicGradeOptions,
    topicGrades,
    topicSearchQuery,
    quizSearchQuery,
    quizDialog,
    rootRoute,
    routeMode,
    runButtonAction,
    selectedContest,
    setContestDialog,
    setContestTab,
    setMigrationResults,
    setMoveTopicDialogOpen,
    setFolderInfoDialogOpen,
    setPage,
    setTopicGrades,
    setTopicSearchQuery,
    setQuizSearchQuery,
    setQuizDialog,
    setQuizTab,
    setTopicDictionary,
    setTopicInfoDirty,
    setTopicEditorLanguage,
    snapshot,
    syncPlan,
    toast,
    topicDictionary,
    topicInfoDirty,
    topicEditorLanguage,
    topicResourceError,
    visibleContests,
    visibleQuizzes,
  });
}
