import { contentCrumbLabels, v3FolderLabel, v3TopicRelativePath } from "../../domain/content-v3-folders";
import { contextLetter, findQuestionIndexByRouteKey, isContextQuestion, questionRouteKey } from "../../domain/shared-context";
import { ContextPassagePreview, QuestionContextChip, contextPreviewText, type QuizContextOption } from "./QuestionSettingsAction";
import { lazy, Suspense, type Dispatch, type SetStateAction } from "react";
import { CheckCheck, ExternalLink, FolderInput, FolderOpen, ListOrdered, Pencil, Plus, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import type { ContestQuizQuestionRecord, QuizSummary } from "../../../../shared/domain/models";
import { QuizCrudDialog } from "../../components/CrudDialogs";
import { Button } from "../../../../shared/ui/Button";
import { PageHeader } from "../../../../shared/ui/PageHeader";
import { QuestionNavigator } from "../../../../shared/ui/QuestionNavigator";
import { Tabs } from "../../../../shared/ui/Tabs";
import { DataTable, type DataColumn } from "../../../../shared/ui/DataTable";
import { ActionMenu } from "../../../../shared/ui/ActionMenu";
import { MarketplaceMetadataSection } from "../../components/MarketplaceMetadataSection";
import { AccordionGroup } from "../../../../shared/ui/Accordion";
import { MarketplaceStateCell } from "../../components/MarketplaceStateCell";
import { marketplaceTopicState } from "../../../../features/topics/domain/marketplace-topic-state";
import type { MarketplaceTopicMetadata } from "../../../../features/topics/domain/content-v2";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import { effectiveQuizReviewCounts, QuestionOrderActions, type QuestionListItem, type QuizDetailTab } from "./shared";
import { QuizSharedCodeTab } from "./QuizSharedCodeTab";
import { PageLoading } from "../../../../shared/ui/PageLoading";
import { QuizCompareTab } from "./QuizCompareTab";
import { QuestionTestQuizContext } from "../../../quiz-editor/components/QuestionTestButton";
import { isBulkCodexQuestionCandidate, wasGeneratedByCurrentCodexSkill } from "../../../ai/domain/bulk-question-generation";
import { AiGeneratedIndicator } from "../../components/AiGeneratedIndicator";
import type { QuestionEditorTab } from "../../../quiz-editor/components/QuestionEditorTabs";
import { createQuizReviewSaveActions } from "./quiz-review-save-actions";
import type { QuestionSaveFailure } from "../../domain/question-batch-save";
import { PdfReimportAction } from "./PdfReimportAction";
import { QuizAiJobs } from "../../../jobs/components/QuizAiJobs";
import { adjacentQuestionValue } from "../../../../shared/ui/question-navigation";
import { V3TopicMoveDialog } from "../../components/V3TopicMoveDialog";
import { QuizOriginMismatchTab } from "./QuizOriginMismatchTab";
import { QuizHeaderSlot } from "./quiz-header-slot";
import { DynamicBulkReviewRevision, QuizDynamicBulkReview, reloadDynamicReviewEditors } from "./QuizDynamicBulkReview";
import { QuizNormalizationScope, QuizNormalizeQuestions } from "./QuizNormalizeQuestions";
import { QuizAnswerChecksTab } from "./QuizAnswerChecksTab";
import { checkAnswersAvailable } from "./V3CheckAnswers";
import { convertLatexAvailable } from "./V3ConvertLatex";
import { convertDynamicAvailable } from "./V3ConvertDynamic";
import { detectContextsAvailable } from "./V3DetectContexts";
import { isAiCliProviderPreference } from "../../../../shared/domain/ai-cli-provider";
import { QuestionSearchReplace } from "./QuizSearchReplace";

/**
 * Deprecated quiz tabs switch. The Mismatches and Code tabs are hidden (see `deprecatedQuizTabs` in
 * quiz-tab-preference.ts). Their components and panels are kept; set this to true to show them again.
 */
const DEPRECATED_TABS_VISIBLE = false;

const DynamicQuestionEditor = lazy(() => import("../../../v2/pages/V2DynamicQuestionEditPage")
  .then(module => ({ default: module.V2DynamicQuestionEditPage })));

type QuizOverviewContext = Record<string, any> & {
  questionRecords: import("../../../../shared/domain/models").QuizQuestionRecord[];
  questions: QuestionListItem[];
  displayedQuestions: QuestionListItem[];
  questionColumns: DataColumn<QuestionListItem>[];
  alphabetColumns: DataColumn<QuestionListItem>[];
  setPendingQuestionNo: Dispatch<SetStateAction<string | null>>;
  setQuestionEditorTab: Dispatch<SetStateAction<QuestionEditorTab>>;
  setSelectedQuestion: Dispatch<SetStateAction<number | null>>;
  version: "v1" | "v2";
  /** Whether the route names the question (`?question=`). */
  questionInRoute: boolean;
  parentFolder?: string;
  openTopicList(folder?: string): void;
};

export function renderQuizOverview(context: QuizOverviewContext) {
  const isV3 = context.dataset === "v3";
  const {
    alphabetColumns,
    buttonAction,
    compareQuestionIndex: requestedCompareQuestionIndex,
    contestRoute,
    createQuestion,
    displayedQuestions,
    dynamicReviewBusy,
    dynamicReviewDirty,
    goBack,
    locale,
    managerApi,
    moveTopicDialogOpen,
    markAllQuestionsReviewed,
    moveOrderedQuestionTo,
    onRouteChange,
    onSnapshotChange,
    questionColumns,
    questionOrder,
    questionOrderDirty,
    questionRecords,
    questions,
    quiz,
    quizDialog,
    quizContest,
    quizPublishCopy,
    quizTab,
    routeMode,
    rootRoute,
    runButtonAction,
    saveQuestionOrder,
    setPage,
    setContestTab,
    setDynamicReviewBusy,
    setDynamicReviewDirty,
    setMoveTopicDialogOpen,
    setCompareQuestionIndex,
    setPendingQuestionNo,
    setQuestionEditorTab,
    setQuestionDraftRecord,
    setQuestionOrder,
    setQuestionRecords,
    setQuizTab,
    setQuizDialog,
    setSelectedQuestion,
    setStandaloneReview,
    sourceError,
    sourceLoading,
    standaloneReview,
    snapshot,
    toast,
    verifiedCount,
    version,
  } = context;
  const marketplaceCopy = (locale === "vi" ? vi : en).marketplaceManager;
  const staticReview = version === "v2" && !standaloneReview;
  const compareCopy = (locale === "vi" ? vi : en).quizCompare;
  const contentCopy = (locale === "vi" ? vi : en).contentV2;
  const bulkAiCopy = (locale === "vi" ? vi : en).quizBulkAi;
  const folderCopy = (locale === "vi" ? vi : en).contentV3Folders;
  const topicByPath = new Map<string, { title: string }>(snapshot.contentV2.topics.map(
    (topic: { filePath: string; title: string }) => [v3TopicRelativePath(topic.filePath), topic],
  ));
  const owningTopic = snapshot.contentV2.topics.find((topic: { id: string }) => topic.id === quiz.contest);
  const ancestorSegments = owningTopic ? v3TopicRelativePath(owningTopic.filePath).split("/").filter(Boolean).slice(0, -1) : [];
  const contentQuiz = snapshot.contentV2.quizzes.find(
    (item: { topicId: string; id: string }) =>
      item.topicId === quiz.contest && item.id === quiz.id,
  );
  const marketplaceQuizReview = effectiveQuizReviewCounts(
    verifiedCount,
    questions.filter(question => !question.syncIgnored).length,
    quiz.reviewedQuestionCount,
    quiz.questionCount ?? 0,
  );
  const bulkAiCandidates = questionRecords.filter(isBulkCodexQuestionCandidate);
  const aiGeneratedCount = questionRecords.filter(wasGeneratedByCurrentCodexSkill).length;
  const questionRouteId = (record: ContestQuizQuestionRecord) =>
    snapshot.contentV2.questions.find(
      (item: { topicId: string; quizId: string; id: string; order: number }) =>
        item.topicId === quiz.contest
        && item.quizId === quiz.id
        && item.order + 1 === Number(record.question_no),
    )?.id ?? String(record.question_no);
  const reconcileQuestionRecords = (saved: QuizOverviewContext["questionRecords"]) => {
    const byNumber = new Map(saved.map(question => [String(question.question_no), question]));
    setQuestionRecords((current: QuizOverviewContext["questionRecords"]) => current.map(question =>
      byNumber.get(String(question.question_no)) ?? question));
  };
  const saveQuestionRecords = async (records: ContestQuizQuestionRecord[],
    onFailure?: QuestionSaveFailure<ContestQuizQuestionRecord>) => {
    if (!managerApi.saveQuizQuestions) throw new Error("Batch question saving is unavailable.");
    const saved = await managerApi.saveQuizQuestions(quiz.manifestPath, records, onFailure);
    reconcileQuestionRecords(saved);
    return saved as ContestQuizQuestionRecord[];
  };
  const notify = (title: string, description: string, error?: boolean) =>
    toast.show({ title, description, ...(error ? { variant: "error" } : {}) });
  const quizReviewRoute = isV3
    ? `${contestRoute(quiz.contest).replace(/^\/topics/, "/v2/topics/content-v3")}/quizzes/${encodeURIComponent(quiz.id)}`
    : `/v2/topics/content/${quiz.contest}/quizzes/${quiz.id}`;
  // The Dynamic tab skips shared context passages: they only have a Static version.
  const skipsContexts = isV3 && quizTab === "dynamic";
  const isContextAt = (index: number) =>
    Boolean(questions[index]) && isContextQuestion(questions[index].record as ContestQuizQuestionRecord);
  const requestedIndex = Math.min(
    Math.max(Number(requestedCompareQuestionIndex) || 0, 0),
    Math.max(questions.length - 1, 0),
  );
  // A link to a context on the Dynamic tab (`?question=A`) opens the first real question instead.
  const compareQuestionIndex = skipsContexts && isContextAt(requestedIndex)
    ? Math.max(questions.findIndex((_, index) => !isContextAt(index)), 0)
    : requestedIndex;
  // The quiz's context passages, lettered in order, for the context chip above the dynamic preview.
  const dynamicContextOptions: QuizContextOption[] = (questionRecords as ContestQuizQuestionRecord[])
    .filter(record => isContextQuestion(record))
    .sort((left, right) => Number(left.question_no) - Number(right.question_no))
    .map((record, index) => ({
      id: record.contextId ?? "",
      letter: contextLetter(index),
      questionNo: record.question_no,
      preview: contextPreviewText(record, locale).replace(/\s+/g, " ").trim().slice(0, 280),
    }));
  const renderContextPassage = (context: QuizContextOption) => <ContextPassagePreview
    manifestPath={quiz.manifestPath} supportedLanguages={quiz.supportedLanguages ?? ["en", "vi"]} locale={locale}
    record={(questionRecords as ContestQuizQuestionRecord[])
      .find(item => isContextQuestion(item) && String(item.question_no) === String(context.questionNo))} />;
  // The Dynamic tab has no context passages, so "Go to context" opens the passage on the Static tab.
  const openContextOnStaticTab = (context: QuizContextOption) => {
    if (dynamicReviewBusy || (dynamicReviewDirty && !window.confirm(compareCopy.dynamicNavigateUnsaved))) return;
    const index = questions.findIndex(question => String(question.record.question_no) === String(context.questionNo));
    setQuizTab("review");
    if (index >= 0) setCompareQuestionIndex(index);
  };
  const shownContextRef = (questions[compareQuestionIndex]?.record as ContestQuizQuestionRecord | undefined)?.contextRef;
  /** The context chip of the question the Dynamic or Answer checks tab shows. */
  const shownContextChip = shownContextRef ? <QuestionContextChip contextRef={shownContextRef}
    contexts={dynamicContextOptions} locale={locale} renderContext={renderContextPassage} onOpen={openContextOnStaticTab} /> : undefined;
  const selectReviewQuestion = (index: number) => {
    if (skipsContexts && isContextAt(index)) return;
    if (quizTab === "dynamic" && (dynamicReviewBusy || (dynamicReviewDirty
      && index !== compareQuestionIndex && !window.confirm(compareCopy.dynamicNavigateUnsaved)))) return;
    setCompareQuestionIndex(index);
  };
  const advanceToNextUnreviewed = (stage: "static" | "dynamic", questionNumber: string) => {
    const nextNumber = adjacentQuestionValue(
      questions.filter((_, index) => stage !== "dynamic" || !isContextAt(index)).map((question) => ({
        value: question.number,
        reviewed: question.syncIgnored || (stage === "dynamic" ? question.dynamicVerified : question.staticVerified),
      })),
      questionNumber,
      1,
      true,
    );
    if (nextNumber === undefined) return;
    const nextIndex = questions.findIndex((question) => question.number === nextNumber);
    if (nextIndex >= 0) selectReviewQuestion(nextIndex);
  };
  const reviewSaveActions = createQuizReviewSaveActions({
    manifestPath: quiz.manifestPath,
    locale,
    copy: compareCopy,
    toast,
    saveQuestion: (path, record) => managerApi.saveQuizQuestion(path, record),
    loadQuestions: path => managerApi.loadQuizQuestions(path) as Promise<ContestQuizQuestionRecord[]>,
    reconcile: (saved) => setQuestionRecords((current: ContestQuizQuestionRecord[]) =>
      current.map((question) =>
        String(question.question_no) === String(saved.question_no) ? saved : question,
      )),
  });
    return (
      <QuizNormalizationScope key={quiz.key}>{normalizationTargets => <section className={`manager editor-page${quizTab === "dynamic" ? " has-dynamic-review-tab" : ""}`}>
        <PageHeader
          className={quizTab === "review" ? "quiz-compare-page-header" : ""}
          eyebrow={standaloneReview ? contentCopy.questionDetail : "Quiz detail"}
          crumbLabels={contentCrumbLabels({ dataset: isV3 ? "v3" : "v2", topics: snapshot.contentV2.topics, locale, otherLabel: folderCopy.other,
            quiz: { topicId: quiz.contest, id: quiz.id, title: quiz.title } })}
          breadcrumbs={[
            {
              label: isV3 ? (locale === "vi" ? vi : en).v2Dashboard.contentV3 : routeMode === "topics" ? "Topics" : "Contests",
              onClick: () => context.openTopicList(),
            },
            ...(isV3 ? ancestorSegments.map((segment: string, index: number) => {
              const path = ancestorSegments.slice(0, index + 1).join("/");
              return { label: topicByPath.get(path)?.title ?? v3FolderLabel(segment, folderCopy.other),
                onClick: () => context.openTopicList(path) };
            }) : context.parentFolder ? [{
              label: v3FolderLabel(context.parentFolder, (locale === "vi" ? vi : en).contentV3Folders.other),
              onClick: () => context.openTopicList(context.parentFolder),
            }] : []),
            {
              label: quizContest?.title ?? quiz.contest.toUpperCase(),
              onClick: goBack,
            },
            ...(standaloneReview ? [{
              label: quiz.title,
              onClick: () => {
                setStandaloneReview(false);
                setQuizTab(isV3 && quiz.type === "contest" ? "review" : "questions");
              },
            }] : []),
          ]}
          title={standaloneReview
            ? questions[compareQuestionIndex]?.label ?? compareCopy.questionLabel.replace("{number}", String(compareQuestionIndex + 1))
            : quiz.title}
          titleAction={
            <>
              {aiGeneratedCount > 0 && <AiGeneratedIndicator locale={locale} kind="quiz" />}
              {version === "v2" && !isV3 && quiz.type === "contest" && quiz.hasSourcePdf &&
                <PdfReimportAction locale={locale} quiz={quiz} onDeprecated={() => {
                  onSnapshotChange({
                    ...snapshot,
                    contentV2: {
                      ...snapshot.contentV2,
                      quizzes: snapshot.contentV2.quizzes.map((item: typeof contentQuiz) =>
                        item.topicId === quiz.contest && item.id === quiz.id ? { ...item, deprecated: true } : item),
                    },
                  });
                }} />}
              {isV3 ? <ActionMenu iconButton buttonClassName="ui-page-header-folder"
                label={folderCopy.folderActions} triggerIcon={<FolderOpen />} disabled={Boolean(buttonAction)} items={[
                  { id: "open-folder", label: folderCopy.openFolder, icon: FolderOpen,
                    onSelect: () => void runButtonAction("show-quiz-folder", () => managerApi.showInFolder(quiz.manifestPath)) },
                  { id: "move-folder", label: folderCopy.moveToAnotherFolder, icon: FolderInput,
                    onSelect: () => setMoveTopicDialogOpen(true) },
                ]} /> : <Button
                  className="ui-page-header-folder" icon={<FolderOpen />} variant="icon"
                  disabled={Boolean(buttonAction)} aria-label={folderCopy.openFolder} title={folderCopy.openFolder}
                  onClick={() => void runButtonAction("show-quiz-folder", () => managerApi.showInFolder(quiz.manifestPath))}
                />}
              {isV3 && <Button className="ui-page-header-folder" icon={<Pencil />} variant="icon"
                aria-label={folderCopy.editInfo} title={folderCopy.editInfo}
                onClick={() => setQuizDialog(quiz)} />}
            </>
          }
          navigation={(quizTab === "review" || quizTab === "dynamic") && questions.length > 0 ? (
            <div className="quiz-question-navigation-actions">{isV3 && quiz.type === "contest" && (quizTab === "dynamic" || staticReview)
              && <QuizNormalizeQuestions targets={normalizationTargets} locale={locale}
                reviewTab={quizTab === "dynamic" ? "dynamic" : "static"}
                questions={questionRecords as ContestQuizQuestionRecord[]} sharedCode={quiz.sharedCode ?? ""}
                disabled={sourceLoading || Boolean(buttonAction) || !managerApi.saveNormalizedQuestions
                  || (quizTab === "dynamic" && (dynamicReviewBusy || dynamicReviewDirty))}
                queueArtwork={quiz.hasSourcePdf ? async (artworkMode) => {
                  const skip = questionRecords.filter(question => normalizationTargets.hasOpenEdits(String(question.question_no)))
                    .map(question => questionRouteId(question as ContestQuizQuestionRecord));
                  await window.getgo.startDynamicQuestionAiJob({
                    operation: artworkMode === "reimport" ? "pdf-reimport" : "pdf-reextract-images", route: quizReviewRoute, manifestPath: quiz.manifestPath,
                    question: { question_no: "" }, context: { title: quiz.title, skip, locale, artworkMode,
                      // The AI re-extraction runs the /re-extract-images conversation command, which needs the quiz context.
                      ...(artworkMode === "ai" ? { topicId: quiz.contest, quizId: quiz.id, year: quiz.year, grade: quiz.grade, round: quiz.round } : {}) },
                    instructions: "",
                  });
                } : undefined}
                queueFillMissing={quiz.hasSourcePdf && /\/manifest\.json$/.test(quiz.manifestPath) ? async () => {
                  // A PDF create job on an existing quiz with the same source.pdf only backfills what is missing.
                  await window.getgo.startDynamicQuestionAiJob({
                    operation: "pdf-create", route: quizReviewRoute, question: { question_no: "" }, instructions: "",
                    context: { sourcePdfPath: quiz.manifestPath.replace(/manifest\.json$/, "source.pdf"), quizId: quiz.id, title: quiz.title,
                      description: quiz.description ?? "", year: quiz.year ?? "", grade: quiz.grade ?? "", round: quiz.round ?? "main",
                      supportedLanguages: ["en", "vi"] },
                  });
                } : undefined}
                queueConvertLatex={convertLatexAvailable() ? async () => {
                  const settings = await window.getgo.getSettings();
                  await window.getgo.startConvertLatexJob({ title: quiz.title, route: quizReviewRoute,
                    provider: isAiCliProviderPreference(settings.aiCliProvider) ? settings.aiCliProvider : "auto",
                    quizzes: [{ topicId: quiz.contest, quizId: quiz.id, title: quiz.title }] });
                } : undefined}
                queueConvertDynamic={convertDynamicAvailable() ? async () => {
                  const settings = await window.getgo.getSettings();
                  await window.getgo.startDynamicConversionJob({ title: quiz.title, route: quizReviewRoute,
                    provider: isAiCliProviderPreference(settings.aiCliProvider) ? settings.aiCliProvider : "auto",
                    quizzes: [{ topicId: quiz.contest, quizId: quiz.id, title: quiz.title }] });
                } : undefined}
                queueFixContexts={detectContextsAvailable() ? async () => {
                  const settings = await window.getgo.getSettings();
                  await window.getgo.startDetectContextsJob({ title: quiz.title, route: quizReviewRoute, mode: "fix",
                    provider: isAiCliProviderPreference(settings.aiCliProvider) ? settings.aiCliProvider : "auto",
                    quizzes: [{ topicId: quiz.contest, quizId: quiz.id, title: quiz.title }] });
                } : undefined}
                queueFixSymbols={"startFixSymbolsJob" in window.getgo ? async () => {
                  const settings = await window.getgo.getSettings();
                  await window.getgo.startFixSymbolsJob({ title: quiz.title, route: quizReviewRoute,
                    provider: isAiCliProviderPreference(settings.aiCliProvider) ? settings.aiCliProvider : "auto",
                    quizzes: [{ topicId: quiz.contest, quizId: quiz.id, title: quiz.title }] });
                } : undefined}
                listAssets={async () => (await window.getgo.listQuizPickerAssets(quiz.manifestPath)).map(image => image.id)}
                splitExams={"splitQuizByExam" in window.getgo ? { manifestPath: quiz.manifestPath, done: async result => {
                  toast.show({ title: (locale === "vi" ? vi : en).quizNormalize.splitExams.done.replace("{count}", String(result.quizzes.length)),
                    description: result.quizzes.map(item => item.title).join(", "), variant: "success" });
                  onSnapshotChange(await managerApi.loadTopicsOverview());
                  onRouteChange(`${quizReviewRoute.replace(/\/quizzes\/[^/]+$/, "")}/quizzes/${encodeURIComponent(result.folderId)}/quizzes/${encodeURIComponent(result.quizzes[0].quizId)}?tab=static`);
                } } : undefined}
                saveMany={async changes => {
                  const result = await managerApi.saveNormalizedQuestions(quiz.manifestPath, changes);
                  reconcileQuestionRecords(result.saved);
                  if (quizTab === "dynamic" && result.saved.some((record: ContestQuizQuestionRecord) =>
                    String(record.question_no) === questions[compareQuestionIndex]?.number))
                    reloadDynamicReviewEditors();
                  return result;
                }} />}{isV3 && quiz.type === "contest"
              && <QuizDynamicBulkReview locale={locale}
                questions={questionRecords as ContestQuizQuestionRecord[]}
                sharedCode={quiz.sharedCode ?? ""}
                staticLanguages={quiz.supportedLanguages ?? ["en", "vi"]}
                storageKey={quiz.manifestPath}
                staticOnly={quizTab === "review"}
                disabled={(quizTab === "dynamic" && dynamicReviewBusy) || sourceLoading}
                dirty={quizTab === "dynamic" && dynamicReviewDirty}
                dirtyConfirm={compareCopy.dynamicNavigateUnsaved}
                loadQuestions={async () => {
                  const records = await managerApi.loadQuizQuestions(quiz.manifestPath) as ContestQuizQuestionRecord[];
                  // Show what was checked, but keep questions that are being edited on the page.
                  reconcileQuestionRecords(records.filter(record => !normalizationTargets.hasOpenEdits(String(record.question_no))));
                  return records;
                }}
                saveMany={saveQuestionRecords}
                onOpenQuestion={record => {
                  const index = questions.findIndex(question => String(question.number) === String(record.question_no));
                  if (index >= 0) setCompareQuestionIndex(index);
                }}
                notify={notify} />}{quizTab === "dynamic" && questions[compareQuestionIndex] && !isContextAt(compareQuestionIndex)
                // The Dynamic tab shows one question at a time, so find/replace only touches that question.
                && <QuestionSearchReplace locale={locale}
                  record={questions[compareQuestionIndex].record as ContestQuizQuestionRecord}
                  disabled={dynamicReviewBusy || sourceLoading}
                  dirty={dynamicReviewDirty}
                  dirtyConfirm={compareCopy.dynamicNavigateUnsaved}
                  saveMany={saveQuestionRecords}
                  notify={notify}
                  onPreview={() => undefined} />}<QuizAiJobs locale={locale} topicId={quiz.contest}
              stage={isV3 ? quizTab === "dynamic" ? "dynamic" : "static" : undefined}
              route={quizReviewRoute}
              canRefresh={() => !sourceLoading && !dynamicReviewDirty && !dynamicReviewBusy && !buttonAction
                && !questionRecords.some(record => normalizationTargets.hasOpenEdits(String(record.question_no)))}
              onRepairCompleted={async canApply => {
                const records = await managerApi.loadQuizQuestions(quiz.manifestPath);
                if (!canApply()) return false;
                reconcileQuestionRecords(records);
                if (quizTab === "dynamic") reloadDynamicReviewEditors();
                return true;
              }}
              onNavigate={(route) => {
              const number = new URL(route, "http://getgo.local").searchParams.get("question");
              if (!number) {
                onRouteChange(route, { reopen: true });
                return;
              }
              const index = findQuestionIndexByRouteKey(questions.map(question => question.record), number);
              if (index >= 0) selectReviewQuestion(index);
            }} /><QuestionNavigator
              keyboardNavigation
              value={String(compareQuestionIndex)}
              items={questions.map((question, index) => ({ question, index }))
                .filter(({ index }) => !skipsContexts || !isContextAt(index))
                .map(({ question, index }) => ({
                value: String(index),
                label: question.label,
                description: question.category === "—" ? undefined : question.category,
                ignoredLabel: question.syncIgnored ? compareCopy.syncIgnoredBadge : undefined,
                reviewed: quizTab === "dynamic" ? question.dynamicVerified : staticReview ? question.staticVerified : question.reviewed,
              }))}
              disabled={quizTab === "dynamic" && dynamicReviewBusy}
              onValueChange={(value) => selectReviewQuestion(Number(value))}
            /></div>
          ) : isV3 && (quizTab === "mismatches" || quizTab === "checks") && quiz.type === "contest" ? <QuizHeaderSlot /> : undefined}
          actions={standaloneReview ? undefined : isV3 ? undefined :
            <>
              {contentQuiz && (
                  <MarketplaceStateCell
                    locale={locale}
                    value={marketplaceTopicState(contentQuiz.marketplace)}
                    target="quizzes"
                    id={quiz.id}
                    topicId={quiz.contest}
                    api={managerApi}
                    quizReview={{
                      manifestPath: quiz.manifestPath,
                      reviewed: marketplaceQuizReview.reviewed,
                      total: marketplaceQuizReview.total,
                    }}
                    compact={false}
                    onSaved={(value) => toast.show({
                          title: marketplaceCopy.stateUpdated,
                          description: marketplaceCopy.stateUpdatedDescription.replace(
                            "{state}",
                            marketplaceCopy.states[value],
                          ),
                        })}
                    onError={(error) => toast.show({ title: marketplaceCopy.publishFailed, description: String(error), variant: "error" })}
                  />
              )}
              {quizTab === "info" ? <Button
                  icon={<Trash2 size={15} />}
                  loading={buttonAction === "delete-quiz"}
                  variant="solid"
                  color="danger"
                  disabled={Boolean(buttonAction)}
                  onClick={() => {
                    if (
                      !window.confirm(
                        `Delete ${quiz.title}? This will move the quiz folder to Trash.`,
                      )
                    )
                      return;
                    void runButtonAction("delete-quiz", async () => {
                      const next = await managerApi.deleteQuiz(
                        quiz.manifestPath,
                      );
                      const parentRoute = contestRoute(quiz.contest);
                      onRouteChange(parentRoute);
                      setContestTab("quizzes");
                      setPage({ kind: "contest", contest: quiz.contest });
                      onSnapshotChange(next);
                      toast.show({
                        title: "Quiz deleted",
                        description: `${quiz.title} was moved to Trash.`,
                      });
                    });
                  }}
                >
                  Delete quiz
                </Button> : quizTab === "dictionary" || quizTab === "review" ? null : questionOrder ? (
              <QuestionOrderActions
                dirty={questionOrderDirty}
                busy={Boolean(buttonAction)}
                onCancel={() => setQuestionOrder(null)}
                onSave={saveQuestionOrder}
              />
            ) : (
              <>
                {quizTab === "questions" && quiz.type === "contest" && (
                  <Button
                    icon={<Sparkles size={15} />}
                    variant="outline"
                    color="neutral"
                    loading={buttonAction === "bulk-ai-generate"}
                    disabled={Boolean(buttonAction)}
                    title={bulkAiCandidates.length === 0 ? bulkAiCopy.nothingToGenerate : undefined}
                    onClick={() => {
                      if (bulkAiCandidates.length === 0) {
                        toast.show({
                          title: bulkAiCopy.nothingToGenerate,
                          description: bulkAiCopy.nothingToGenerateDescription,
                        });
                        return;
                      }
                      void runButtonAction("bulk-ai-generate", async () => {
                        const job = await managerApi.startAiMigrationJob({
                          manifestPath: quiz.manifestPath,
                          context: {
                            contestId: quiz.contest,
                            quizId: quiz.id,
                            title: quiz.title,
                            year: quiz.year,
                            grade: quiz.grade,
                            round: quiz.round,
                          },
                        });
                        toast.show({
                          title: bulkAiCopy.queued,
                          description: bulkAiCopy.queuedDescription.replace("{count}", String(job.total)),
                          job: job.id,
                        });
                      });
                    }}
                  >
                    {bulkAiCopy.action}
                  </Button>
                )}
                <Button
                  icon={<Plus size={15} />}
                  variant="solid"
                  loading={buttonAction === "create-question"}
                  disabled={sourceLoading || Boolean(buttonAction)}
                  onClick={() =>
                    void runButtonAction("create-question", createQuestion)
                  }
                >
                  {quiz.type === "contest"
                    ? "Add question"
                    : quiz.type === "pronunciation"
                      ? "Add pronunciation"
                      : "Add letter"}
                </Button>
                <ActionMenu
                  label={quizPublishCopy.more}
                  disabled={sourceLoading || Boolean(buttonAction)}
                  items={[
                    ...(contentQuiz?.src
                      ? [{
                          id: "view-source",
                          label: "View source",
                          icon: ExternalLink,
                          onSelect: () => void runButtonAction("view-source", () =>
                            window.getgo.openContentSource(contentQuiz.src!, contentQuiz.filePath)),
                        }]
                      : []),
                    ...(contentQuiz && managerApi.forceSyncContentV2Quiz
                      ? [{
                          id: "force-sync",
                          label: quizPublishCopy.forceSync,
                          icon: RefreshCw,
                          onSelect: () =>
                            void runButtonAction("force-sync", async () => {
                              await managerApi.forceSyncContentV2Quiz(
                                quiz.contest,
                                quiz.id,
                              );
                              toast.show({
                                title: quizPublishCopy.forceSyncSuccessTitle,
                                description: quizPublishCopy.forceSyncSuccessDescription,
                                variant: "success",
                              });
                            }),
                        }]
                      : []),
                    ...(!isV3 || quiz.type !== "contest" ? [{
                      id: "mark-all-reviewed",
                      label: quizPublishCopy.markAllReviewed,
                      icon: CheckCheck,
                      disabled:
                        questions.length === 0 ||
                        verifiedCount === questions.length,
                      onSelect: () =>
                        void runButtonAction(
                          "mark-all-reviewed",
                          markAllQuestionsReviewed,
                        ),
                    }] : []),
                    {
                      id: "reorder",
                      label: "Reorder questions",
                      icon: ListOrdered,
                      disabled: questions.length < 2,
                      onSelect: () =>
                        setQuestionOrder(
                          questions.map((question) => question.number),
                        ),
                    },
                  ]}
                />
              </>
            )}
            </>
          }
        />
        {moveTopicDialogOpen && (() => {
          const currentTopic = snapshot.contentV2.topics.find((topic: { id: string }) => topic.id === quiz.contest);
          const currentPath = currentTopic ? v3TopicRelativePath(currentTopic.filePath) : "";
          return <V3TopicMoveDialog
            locale={locale}
            currentPath={currentPath}
            itemType="quiz"
            itemName={quiz.title}
            loadChildren={path => window.getgo.listContentV3FolderChildren(path)}
            createFolder={(parentPath, name) => window.getgo.createContentV3Folder(parentPath, name)}
            onClose={() => setMoveTopicDialogOpen(false)}
            onMove={async destinationPath => {
              const nextPath = await window.getgo.moveContentV3Quiz(currentPath, quiz.id, destinationPath);
              const next = await managerApi.loadTopicsOverview();
              onSnapshotChange(next);
              setMoveTopicDialogOpen(false);
              onRouteChange(`${rootRoute}/${nextPath.split("/").map(encodeURIComponent).join("/")}/quizzes/${encodeURIComponent(quiz.id)}?tab=${quizTab}`);
              const destinationTopic = next.contentV2.topics.find((topic: { filePath: string }) =>
                v3TopicRelativePath(topic.filePath) === nextPath);
              const movedQuiz = next.quizzes.find((candidate: QuizSummary) =>
                candidate.id === quiz.id && candidate.contest === destinationTopic?.id);
              if (movedQuiz) setPage({ kind: "quiz", quiz: movedQuiz });
              toast.show({ title: folderCopy.quizMoved, description: folderCopy.quizMovedDescription });
            }}
          />;
        })()}
        {isV3 && quizDialog && typeof quizDialog === "object" && quizDialog.key === quiz.key && quizContest &&
          <QuizCrudDialog quiz={quiz} contest={quizContest} onClose={() => setQuizDialog(null)}
            onDeleted={async () => {
              await window.getgo.deleteContentV2Quiz(quiz.contest, quiz.id, "v3");
              onSnapshotChange(await managerApi.loadTopicsOverview());
              setQuizDialog(null);
              setPage({ kind: "contest", contest: quiz.contest });
            }}
            onSaved={async input => {
              const next = await managerApi.updateQuiz(quiz.manifestPath, input);
              onSnapshotChange(next);
              const updated = next.quizzes.find((item: QuizSummary) => item.id === quiz.id && item.contest === quiz.contest);
              if (updated) setPage({ kind: "quiz", quiz: updated });
              setQuizDialog(null);
              toast.show({ title: folderCopy.infoSaved, description: folderCopy.infoSavedDescription });
            }} />}
        {!standaloneReview && <Tabs<QuizDetailTab>
          variant="underline"
          className={`contest-detail-tabs${quizTab === "review" ? " is-compare" : ""}`}
          ariaLabel="Quiz detail"
          value={quizTab}
          onChange={(tab) => {
            if (quizTab === "dynamic" && tab !== quizTab && (dynamicReviewBusy
              || (dynamicReviewDirty && !window.confirm(compareCopy.dynamicNavigateUnsaved)))) return;
            setStandaloneReview(false);
            setQuizTab(tab);
          }}
          items={[
            (!isV3 && quiz.type === "contest") || quiz.type === "pronunciation"
              ? {
                  id: "questions" as const,
                  label: "Questions",
                }
              : quiz.type === "alphabet"
                ? {
                    id: "alphabets" as const,
                    label: "Alphabets",
                  }
                : null,
            quiz.type === "contest"
              ? { id: "review" as const, label: isV3 ? compareCopy.staticPanel : compareCopy.tab }
              : null,
            isV3 && quiz.type === "contest" ? { id: "dynamic" as const, label: compareCopy.dynamicPanel } : null,
            isV3 && quiz.type === "contest" && checkAnswersAvailable()
              ? { id: "checks" as const, label: (locale === "vi" ? vi : en).answerChecks.tab } : null,
            // Deprecated: the Mismatches tab is hidden; its panel below is kept (see deprecatedQuizTabs).
            DEPRECATED_TABS_VISIBLE && isV3 && quiz.type === "contest" ? { id: "mismatches" as const, label: (locale === "vi" ? vi : en).originMismatch.tab } : null,
            !isV3 ? { id: "info" as const, label: "Info" } : null,
            // Deprecated: the Code tab is hidden; its panel below is kept (see deprecatedQuizTabs).
            DEPRECATED_TABS_VISIBLE && quiz.relativePath.startsWith("content-v2/") &&
            quiz.type === "contest"
              ? { id: "code" as const, label: "Code" }
              : null,
          ].filter((item): item is Exclude<typeof item, null> => Boolean(item))}
        />}
        {!isV3 && quizTab === "info" && quizContest && (
          <AccordionGroup defaultExpanded="general" preferenceKey={`quiz:${quiz.id}:information-section`}>
            <QuizCrudDialog
              embedded
              quiz={quiz}
              contest={quizContest}
              onClose={() => undefined}
              onSaved={async (input) => {
                const next = await managerApi.updateQuiz(quiz.manifestPath, {
                  title: input.title,
                  icon: input.icon,
                  sharedCode: input.sharedCode,
                  type: input.type,
                  language: input.language,
                  grade: input.grade,
                  round: input.round,
                  year: input.year,
                  status: input.status,
                  quizBuilderApiVersion: input.quizBuilderApiVersion,
                });
                onSnapshotChange(next);
                const updated = next.quizzes.find(
                  (item: QuizSummary) => item.key === quiz.key,
                );
                if (updated) setPage({ kind: "quiz", quiz: updated });
                toast.show({
                  title: "Quiz updated",
                  description: `${input.title} was saved.`,
                });
              }}
            />
            {/[\\/]content(?:-v2)?[\\/]topics[\\/]/.test(quizContest.settingsPath) && (
              <MarketplaceMetadataSection
                recordKey={`quiz:${quiz.contest}/${quiz.id}`}
                locale={locale}
                load={() => managerApi.loadContentV2Quiz(quiz.contest, quiz.id)}
                loadParentMarketplace={async () => {
                  const topic = await window.getgo.loadContentV2Topic(quiz.contest);
                  return {
                    ...(topic.marketplace ?? {}),
                    subjects: topic.marketplace?.subjects ??
                      (topic.type === "competition" ? [topic.subject] : []),
                  } as MarketplaceTopicMetadata;
                }}
                save={async (record) => {
                  if (!("topicId" in record)) throw new Error("Expected quiz metadata.");
                  await managerApi.saveContentV2Quiz(quiz.contest, record);
                }}
              />
            )}
          </AccordionGroup>
        )}
        {quizTab === "code" && quiz.relativePath.startsWith("content-v2/") && (
          <QuizSharedCodeTab
            key={`${quiz.key}:${quiz.sharedCode ?? ""}`}
            quiz={quiz}
            api={managerApi}
            onSnapshotChange={onSnapshotChange}
            onQuizChange={(updated) => setPage({ kind: "quiz", quiz: updated })}
            notify={(title, description, error) => toast.show({ title, description, ...(error ? { variant: "error" } : {}) })}
          />
        )}
        <QuestionTestQuizContext.Provider value={questionRecords as ContestQuizQuestionRecord[]}>
        {isV3 && quizTab === "dynamic" && quiz.type === "contest" && questions[compareQuestionIndex]
          && !isContextAt(compareQuestionIndex) && (
          <Suspense fallback={<PageLoading label={compareCopy.dynamicPageLoading} />}><DynamicBulkReviewRevision>{reloadToken => (
            <DynamicQuestionEditor
              reloadToken={reloadToken}
              locale={locale}
              onDirtyChange={setDynamicReviewDirty}
              route={`${contestRoute(quiz.contest).replace(/^\/topics/, "/v2/topics/content-v3")}/quizzes/${encodeURIComponent(quiz.id)}/${encodeURIComponent(questionRouteId(questions[compareQuestionIndex].record as ContestQuizQuestionRecord))}/dynamic`}
              embedded
              previewBadge={shownContextChip}
              onBusyChange={setDynamicReviewBusy}
              onQuestionSaved={saved => setQuestionRecords((current: QuizOverviewContext["questionRecords"]) =>
                current.map(record => String(record.question_no) === String(saved.question_no) ? saved : record))}
              onReviewAdvance={() => advanceToNextUnreviewed(
                "dynamic",
                questions[compareQuestionIndex].number,
              )}
            />
          )}</DynamicBulkReviewRevision></Suspense>
        )}
        {isV3 && quizTab === "checks" && quiz.type === "contest" && checkAnswersAvailable() && (
          sourceLoading ? <PageLoading label={(locale === "vi" ? vi : en).answerChecks.loading} /> : <QuizAnswerChecksTab
            key={quiz.key} locale={locale} topicId={quiz.contest} quizId={quiz.id} manifestPath={quiz.manifestPath}
            supportedLanguages={quiz.supportedLanguages ?? ["en", "vi"]}
            questions={questions.map(({ record, label, staticVerified }) => ({ id: questionRouteId(record as ContestQuizQuestionRecord),
              record: record as ContestQuizQuestionRecord, label, reviewed: staticVerified }))}
            questionIndex={context.questionInRoute ? compareQuestionIndex : null}
            onSelectQuestion={selectReviewQuestion}
            contextChip={shownContextChip}
            onQuestionSaved={async () => reconcileQuestionRecords(await managerApi.loadQuizQuestions(quiz.manifestPath))}
            onToggleReviewed={reviewSaveActions.toggleStaticReviewedAsShown}
            onOpenQuestion={() => setQuizTab("review")} />
        )}
        {isV3 && quizTab === "mismatches" && quiz.type === "contest" && (
          sourceLoading
            ? <PageLoading label={(locale === "vi" ? vi : en).originMismatch.loading} />
            : <QuizOriginMismatchTab
                key={quiz.key}
                locale={locale} manifestPath={quiz.manifestPath} supportedLanguages={quiz.supportedLanguages ?? ["en", "vi"]}
                questions={questionRecords as ContestQuizQuestionRecord[]}
                sharedCode={quiz.sharedCode ?? ""}
                copy={compareCopy}
                aiContext={{ topicId: quiz.contest, quizId: quiz.id, title: quiz.title,
                  year: quiz.year, grade: quiz.grade, round: quiz.round, locale }}
                dynamicRoute={record =>
                  `/v2/topics/content-v3/${encodeURIComponent(quiz.contest)}`
                  + `/quizzes/${encodeURIComponent(quiz.id)}`
                  + `/${encodeURIComponent(questionRouteId(record))}/dynamic`}
                onSave={async record => {
                  const saved = await managerApi.saveQuizQuestion(quiz.manifestPath, record);
                  setQuestionRecords((current: QuizOverviewContext["questionRecords"]) => current.map(question =>
                    String(question.question_no) === String(saved.question_no) ? saved : question));
                  return saved as ContestQuizQuestionRecord;
                }}
                onSaveMany={saveQuestionRecords}
                onOpenQuestion={record => {
                  const index = questions.findIndex(question => String(question.number) === String(record.question_no));
                  if (index >= 0) setCompareQuestionIndex(index);
                  setQuizTab("dynamic");
                }}
                notify={(title, description, error) => toast.show({ title, description, ...(error ? { variant: "error" } : {}) })}
              />
        )}
        {quizTab === "review" && quiz.type === "contest" && (
          sourceLoading ? (
            <PageLoading label={compareCopy.loading} />
          ) : (
            <QuizCompareTab
              staticReview={staticReview}
              onCreateContextQuestion={isV3 && staticReview && managerApi.createContextQuestion ? async (record) => {
                const result = await managerApi.createContextQuestion!(quiz.manifestPath, String(record.question_no));
                onSnapshotChange(result.snapshot);
                setQuestionRecords(result.questions);
                return result.contextId;
              } : undefined}
              normalizationTargets={isV3 && staticReview ? normalizationTargets : undefined}
              locale={locale}
              manifestPath={quiz.manifestPath}
              hasSourcePdf={quiz.hasSourcePdf}
              questions={questionRecords as ContestQuizQuestionRecord[]}
              activeQuestionNumber={questions[compareQuestionIndex]?.number}
            onLocateStaticQuestion={(record, card) => {
              const number = questionRouteKey(record, questionRecords);
              const index = findQuestionIndexByRouteKey(questions.map(question => question.record), number);
              if (card?.isConnected && index >= 0) {
                setCompareQuestionIndex(index);
                card.scrollIntoView({ block: "start", inline: "nearest" });
                return;
              }
              onRouteChange(`${contestRoute(quiz.contest)}/quizzes/${encodeURIComponent(quiz.id)}?tab=${isV3 ? "static" : "review"}&question=${encodeURIComponent(number)}`, { reopen: true });
            }}
            onAdvanceToNextUnreviewed={advanceToNextUnreviewed}
            staticSearchAction={(record, onPreview) => <QuestionSearchReplace locale={locale} record={record}
              disabled={sourceLoading} saveMany={saveQuestionRecords} notify={notify} onPreview={onPreview} />}
            sharedCode={quiz.sharedCode}
            supportedLanguages={quiz.supportedLanguages ?? ["en", "vi"]}
            copy={compareCopy}
            aiContext={{
              topicId: quiz.contest,
              quizId: quiz.id,
              title: quiz.title,
              year: quiz.year,
              grade: quiz.grade,
              round: quiz.round,
            }}
            dynamicEditRoute={(record) =>
              `/v2/topics/content${isV3 ? "-v3" : ""}/${encodeURIComponent(quiz.contest)}`
              + `/quizzes/${encodeURIComponent(quiz.id)}`
              + `/${encodeURIComponent(questionRouteId(record))}/dynamic`
            }
            onToggleReviewed={reviewSaveActions.saveReviewed}
            onSaveSyncIgnored={isV3 && staticReview ? async record => { await saveQuestionRecords([record]); } : undefined}
            onSaveStaticQuestion={reviewSaveActions.saveStatic}
            onReloadStaticQuestion={reviewSaveActions.reloadStatic}
            onSaveDynamicQuestion={reviewSaveActions.saveDynamic}
            onSaveReflectedQuestion={reviewSaveActions.saveReflected}
            onSaveAiInstruction={async (record) => {
              try {
                const saved = await managerApi.saveQuizQuestion(quiz.manifestPath, record);
                setQuestionRecords((current: ContestQuizQuestionRecord[]) =>
                  current.map((question) =>
                    String(question.question_no) === String(saved.question_no) ? saved : question,
                  ),
                );
                toast.show({
                  title: record.aiInstruction ? compareCopy.aiInstructionSaved : compareCopy.aiInstructionCleared,
                });
              } catch (cause) {
                toast.show({
                  title: compareCopy.aiInstructionSaveFailed,
                  description: cause instanceof Error ? cause.message : String(cause),
                  variant: "error",
                });
                throw cause;
              }
            }}
            onEditDynamicQuestion={(record) => {
              if (version === "v2") {
                onRouteChange(
                  `/topics/${encodeURIComponent(quiz.contest)}/quizzes/${encodeURIComponent(quiz.id)}/${encodeURIComponent(questionRouteId(record))}/dynamic`,
                );
                return;
              }
              const index = questionRecords.findIndex(
                (question) =>
                  String(question.question_no) === String(record.question_no),
              );
              if (index >= 0) setSelectedQuestion(index);
              setQuestionEditorTab("dynamic");
              setPendingQuestionNo(String(record.question_no));
            }}
            />
          )
        )}
        </QuestionTestQuizContext.Provider>
        {quizTab === "questions" && (
          <>
            {sourceError && (
              <div className="error-banner">
                <strong>Editor error</strong>
                <span>{sourceError}</span>
              </div>
            )}
            <DataTable
              horizontalScroll
              ariaLabel="Quiz questions"
              rows={displayedQuestions}
              columns={questionColumns}
              rowKey={(item, index) => `${item.number}-${index}`}
              emptyText={
                sourceLoading
                  ? "Loading questions…"
                  : quiz.questionStorageVersion === "questions-v1"
                    ? "No questions yet. Use Add question to create one."
                    : "No questions could be loaded from the legacy quiz source."
              }
              onRowClick={
                questionOrder
                  ? undefined
                  : (item) => {
                      const index = questions.findIndex(
                        (question) => question.number === item.number,
                      );
                      if (version === "v2" && quiz.type === "contest") {
                        setCompareQuestionIndex(index);
                        setStandaloneReview(true);
                        setQuizTab("review");
                        setSelectedQuestion(null);
                        setQuestionDraftRecord(null);
                        setPendingQuestionNo(null);
                      } else {
                        setSelectedQuestion(index);
                        setQuestionDraftRecord(structuredClone(item.record));
                        setPendingQuestionNo(item.number);
                      }
                    }
              }
              onRowMove={questionOrder ? moveOrderedQuestionTo : undefined}
            />
          </>
        )}
        {quizTab === "alphabets" && (
          <>
            {sourceError && (
              <div className="error-banner">
                <strong>Editor error</strong>
                <span>{sourceError}</span>
              </div>
            )}
            <DataTable
              horizontalScroll
              ariaLabel="Alphabet letters"
              rows={questions}
              columns={alphabetColumns}
              defaultSort={{ key: "letter" }}
              sortLocale={quiz.language ?? "en"}
              rowKey={(item, index) => `${item.number}-${index}`}
              emptyText={
                sourceLoading
                  ? "Loading letters…"
                  : "No letters yet. Use Add letter to create one."
              }
              onRowClick={(item) => {
                const index = questions.findIndex(
                  (question) => question.number === item.number,
                );
                setSelectedQuestion(index);
                setQuestionDraftRecord(structuredClone(item.record));
                setPendingQuestionNo(item.number);
              }}
            />
          </>
        )}
      </section>}</QuizNormalizationScope>
    );

}
