import { contentCrumbLabels, v3FolderLabel, v3TopicRelativePath } from "../../domain/content-v3-folders";
import { FolderInput, FolderOpen, Pencil, Trash2 } from "lucide-react";
import type { QuizCrudInput, RepositoryViewData } from "../../../../shared/domain/models";
import type { ContentV2Topic } from "../../domain/content-v2";
import { QuizCrudDialog } from "../../components/CrudDialogs";
import { PdfQuizCreateDialog } from "../../components/PdfQuizCreateDialog";
import { ContestSettingsDialog } from "../../components/ContestSettingsDialog";
import { V3TopicCreateDialog } from "../../components/V3TopicCreateDialog";
import { MigrationResultsDrawer } from "../../components/MigrationResultsDrawer";
import { Button } from "../../../../shared/ui/Button";
import { PageHeader } from "../../../../shared/ui/PageHeader";
import { Tabs } from "../../../../shared/ui/Tabs";
import { AccordionGroup } from "../../../../shared/ui/Accordion";
import { MarketplaceMetadataSection } from "../../components/MarketplaceMetadataSection";
import { KidLearningDictionaryEditor } from "../../components/KidLearningDictionaryEditor";
import { TopicAssetsEditor } from "../../components/TopicAssetsEditor";
import type { ContestDetailTab } from "./shared";
import { renderManagerList } from "./ManagerList";
import { ManagerHeaderControls } from "./ManagerHeaderControls";
import { MarketplaceStateCell } from "../../components/MarketplaceStateCell";
import { marketplaceTopicState } from "../../../../features/topics/domain/marketplace-topic-state";
import { TopicReviewsManager } from "../../components/TopicReviewsManager";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import { routeCompare, routeTab, V3FolderView } from "./V3FolderView";
import { v3FolderRows } from "../../domain/v3-folder-rows";
import { localizedText, type LocalizedText } from "../../../../shared/domain/localized-text";
import { ActionMenu } from "../../../../shared/ui/ActionMenu";
import { TopicDynamicBulkReview } from "./QuizDynamicBulkReview";
import { V3TopicMoveDialog } from "../../components/V3TopicMoveDialog";
import { V3FolderInfoDialog } from "../../components/V3FolderInfoDialog";
import { V3FolderToolbar } from "./V3FolderToolbar";

type ManagerPageContext = Record<string, any> & {
  snapshot: RepositoryViewData;
};

function EditorLanguageFlag({ language }: { language: "en" | "vi" }) {
  if (language === "vi") return <svg viewBox="0 0 32 20" role="presentation"><rect width="32" height="20" fill="#da251d"/><path fill="#ffec00" d="m16 4 1.35 4.15h4.36l-3.53 2.56 1.35 4.15L16 12.3l-3.53 2.56 1.35-4.15-3.53-2.56h4.36z"/></svg>;
  return <svg viewBox="0 0 32 20" role="presentation"><rect width="32" height="20" fill="#16366f"/><path stroke="#fff" strokeWidth="4" d="M0 0l32 20M32 0 0 20"/><path stroke="#c8102e" strokeWidth="2" d="M0 0l32 20M32 0 0 20"/><path stroke="#fff" strokeWidth="7" d="M16 0v20M0 10h32"/><path stroke="#c8102e" strokeWidth="4" d="M16 0v20M0 10h32"/></svg>;
}

const bothLanguages = (value: LocalizedText) => typeof value === "string" ? { en: value, vi: value } : { en: value.en, vi: value.vi };

export function renderManagerPage(context: ManagerPageContext) {
  const isV3 = context.dataset === "v3";
  const {
    buttonAction,
    contestDialog,
    contestTab,
    contestRoute,
    locale,
    managerApi,
    moveTopicDialogOpen,
    folderInfoDialogOpen,
    migrationResults,
    onRouteChange,
    onSnapshotChange,
    page,
    quizDialog,
    rootRoute,
    requestedV3Path,
    topicRelativePath,
    routeMode,
    runButtonAction,
    selectedContest,
    setContestDialog,
    setContestTab,
    setMigrationResults,
    setMoveTopicDialogOpen,
    setFolderInfoDialogOpen,
    setPage,
    setQuizDialog,
    setTopicDictionary,
    setTopicEditorLanguage,
    snapshot,
    openQuiz,
    toast,
    topicDictionary,
    topicEditorLanguage,
    topicResourceError,
  } = context;
  const isContest = page.kind === "contest";
  const topicMode = routeMode === "topics";
  const folderCopy = (locale === "vi" ? vi : en).contentV3Folders;
  const v3RootLabel = (locale === "vi" ? vi : en).v2Dashboard.contentV3;
  const folderLabel = (name: string) => v3FolderLabel(name, folderCopy.other);
  const topicAncestors = typeof topicRelativePath === "string"
    ? topicRelativePath.split("/").filter(Boolean).slice(0, -1)
    : [];
  const currentV3Path = (topicRelativePath ?? requestedV3Path ?? "").replace(/^\/+|\/+$/g, "");
  const v3Segments = currentV3Path.split("/").filter(Boolean);
  const marketplaceCopy = (locale === "vi" ? vi : en).marketplaceManager;
  const selectedTopic = isContest
    ? snapshot.contentV2.topics.find((topic) => topic.id === page.contest)
    : undefined;
  const v3TopicByPath = new Map(
    snapshot.contentV2.topics.map((topic) => [v3TopicRelativePath(topic.filePath), topic]),
  );
  const v3PathLabel = (path: string, fallback: string) => {
    const topic = v3TopicByPath.get(path);
    return topic
      ? localizedText(topic.localizedTitle ?? topic.title, locale)
      : folderLabel(fallback);
  };
  const folderTopic = selectedTopic ?? v3TopicByPath.get(currentV3Path);
  const topicStateControl = topicMode && selectedTopic ? (
    <MarketplaceStateCell
      locale={locale}
      value={marketplaceTopicState(selectedTopic.marketplace)}
      target="topics"
      id={selectedTopic.id}
      api={managerApi}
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
  ) : null;
  // A coverage cell's comparison is its own page: the folder becomes a crumb (back to its Coverage tab, the cell kept).
  const compare = isV3 ? routeCompare(context.initialRoute) : null;
  const v3Crumbs = v3Segments.length ? [
    { label: v3RootLabel, onClick: () => { onRouteChange(rootRoute); setPage({ kind: "contests" }); } },
    ...v3Segments.slice(0, compare ? undefined : -1).map((segment: string, index: number) => ({
      label: v3PathLabel(v3Segments.slice(0, index + 1).join("/"), segment),
      onClick: () => {
        if (compare && index === v3Segments.length - 1) { onRouteChange(compare.back); return; }
        onRouteChange(`${rootRoute}/${v3Segments.slice(0, index + 1).map(encodeURIComponent).join("/")}`);
        setPage({ kind: "contests" });
      },
    })),
  ] : undefined;
  return (
    <section className="manager">
      <PageHeader
        eyebrow="Quiz manager"
        crumbLabels={contentCrumbLabels({ dataset: isV3 ? "v3" : "v2", topics: snapshot.contentV2.topics, locale, otherLabel: folderCopy.other })}
        breadcrumbs={isV3
          ? v3Crumbs
          : isContest
            ? [
                {
                  label: isV3 ? v3RootLabel : topicMode ? "Topics" : "Contests",
                  onClick: () => {
                    if (isV3) onRouteChange(rootRoute);
                    setPage({ kind: "contests" });
                  },
                },
                ...topicAncestors.map((segment: string, index: number) => ({
                  label: folderLabel(segment),
                  onClick: () => {
                    const relative = topicAncestors.slice(0, index + 1).map(encodeURIComponent).join("/");
                    onRouteChange(`${rootRoute}/${relative}`);
                    setPage({ kind: "contests" });
                  },
                })),
              ]
            : undefined
        }
        title={
          isV3 ? compare ? compare.title(locale) : v3PathLabel(currentV3Path, v3Segments.at(-1) ?? v3RootLabel)
          : isContest
            ? (selectedContest?.title ?? page.contest.toUpperCase())
            : topicMode
              ? context.version === "v2" ? "V2" : "Topics"
              : "Contests"
        }
        titleAction={isV3 ? compare ? undefined : (<>
          {currentV3Path && <Button className="ui-page-header-folder" icon={<Pencil />} variant="icon"
            aria-label={folderCopy.editInfo} title={folderCopy.editInfo}
            onClick={() => setFolderInfoDialogOpen(true)} />}
          <ActionMenu iconButton buttonClassName="ui-page-header-folder" label={folderCopy.folderActions}
            triggerIcon={<FolderOpen />} disabled={Boolean(buttonAction)} items={[
              { id: "open-folder", label: folderCopy.openFolder, icon: FolderOpen,
                onSelect: () => void runButtonAction("show-v3-folder", () => window.getgo.showContentV3Folder(currentV3Path)) },
              { id: "move-folder", label: folderCopy.moveToAnotherFolder, icon: FolderInput,
                disabled: !currentV3Path, onSelect: () => setMoveTopicDialogOpen(true) },
            ]} />
        </>) : isContest && selectedContest ? (
            <Button
              className="ui-page-header-folder"
              icon={<FolderOpen />}
              variant="icon"
              disabled={Boolean(buttonAction)}
              aria-label={`Show ${topicMode ? "topic" : "contest"} in folder`}
              title={`Show ${topicMode ? "topic" : "contest"} in folder`}
              onClick={() =>
                void runButtonAction("show-contest-folder", () =>
                  managerApi.showInFolder(selectedContest.settingsPath),
                )
              }
            />
          ) : undefined}
        actions={
          <>
            {isContest && topicMode && contestTab === "info" && (
              <Button
                className="topic-editor-language-switch"
                variant="icon"
                color="neutral"
                icon={<span className="topic-editor-language-flag"><EditorLanguageFlag language={topicEditorLanguage} /></span>}
                aria-label={topicEditorLanguage === "vi" ? "Switch editor to English" : "Chuyển trình chỉnh sửa sang Tiếng Việt"}
                title={topicEditorLanguage === "vi" ? "Switch to English" : "Chuyển sang Tiếng Việt"}
                onClick={() => setTopicEditorLanguage(topicEditorLanguage === "vi" ? "en" : "vi")}
              />
            )}
            {!isV3 && (!isContest || contestTab === "quizzes") && <ManagerHeaderControls {...context} isContest={isContest} topicMode={topicMode} headerStateControl={isContest ? topicStateControl : null} />}
            {/* Adding and AI act on the folder's contents: on its Coverage tab they are not shown. */}
            {isV3 && routeTab(context.initialRoute) !== "coverage" && <>
              {isContest && selectedContest && managerApi.loadTopicQuizzes && <TopicDynamicBulkReview
                locale={locale}
                topicId={selectedContest.id}
                quizzes={selectedContest.quizzes}
                disabled={Boolean(buttonAction) || !managerApi.saveQuizQuestions}
                loadQuestions={managerApi.loadQuizQuestions}
                saveMany={async (manifestPath, records, onFailure) => {
                  if (!managerApi.saveQuizQuestions) throw new Error("Batch question saving is unavailable.");
                  return managerApi.saveQuizQuestions(manifestPath, records, onFailure);
                }}
                onDone={() => managerApi.loadTopicQuizzes?.(selectedContest.id)}
                onOpenQuestion={(quiz, record) => onRouteChange(
                  `${contestRoute(quiz.contest)}/quizzes/${encodeURIComponent(quiz.id)}?tab=dynamic&question=${encodeURIComponent(String(record.question_no))}`,
                  { reopen: true })}
                notify={(title, description, error) => toast.show({ title, description, ...(error ? { variant: "error" } : {}) })}
              />}
              <V3FolderToolbar locale={locale} snapshot={snapshot} currentPath={currentV3Path}
                folderTitle={currentV3Path ? v3PathLabel(currentV3Path, v3Segments.at(-1) ?? currentV3Path) : v3RootLabel}
                route={["/v2/topics/content-v3", ...v3Segments.map(encodeURIComponent)].join("/")}
                disabled={Boolean(buttonAction)} toast={toast}
                importRequiresTopic={folderCopy.importRequiresTopic}
                canImport={Boolean(isContest && selectedContest)}
                onCreateFolder={() => setContestDialog("create")}
                onImportPdf={() => setQuizDialog("pdf-create")} />
            </>}
            {!isV3 && isContest && selectedContest && (
              <>
                {contestTab !== "quizzes" && topicStateControl}
                {contestTab === "info" && <Button
                  icon={<Trash2 size={15} />}
                  loading={buttonAction === "delete-contest"}
                  variant="solid"
                  color="danger"
                  disabled={Boolean(buttonAction)}
                  onClick={() => {
                    if (
                      !window.confirm(
                        `Delete ${selectedContest.title}? This will move the ${topicMode ? "topic" : "contest"} folder to Trash.`,
                      )
                    )
                      return;
                    void runButtonAction("delete-contest", async () => {
                      const next = await managerApi.deleteContest(
                        selectedContest.id,
                      );
                      onRouteChange(rootRoute);
                      setPage({ kind: "contests" });
                      onSnapshotChange(next);
                      toast.show({
                        title: `${topicMode ? "Topic" : "Contest"} deleted`,
                        description: `${selectedContest.title} was moved to Trash.`,
                      });
                    });
                  }}
                >
                  Delete {topicMode ? "topic" : "contest"}
                </Button>}
              </>
            )}
          </>
        }
      />
      {isContest && !isV3 && (
        <Tabs<ContestDetailTab>
          variant="underline"
          className="contest-detail-tabs"
          ariaLabel={`${topicMode ? "Topic" : "Contest"} detail`}
          value={contestTab}
          onChange={setContestTab}
          items={[
            {
              id: "quizzes",
              label: "Quizzes",
            },
            ...(!isV3 ? [{ id: "info" as const, label: "Info" }] : []),
            ...(!isV3 && topicMode ? [{ id: "reviews" as const, label: (locale === "vi" ? vi : en).topicReviews.tab }] : []),
            ...(!isV3 && topicMode && selectedTopic?.type === "kid-learning"
              ? [
                  { id: "dictionaries" as const, label: "Dictionaries" },
                  { id: "assets" as const, label: "Assets" },
                ]
              : []),
          ]}
        />
      )}
      {!isV3 && isContest && contestTab === "info" && selectedContest && (
        <AccordionGroup defaultExpanded="general" preferenceKey={`contest:${selectedContest.id}:information-section`}>
          <ContestSettingsDialog
            embedded
            topicMode={topicMode}
            editorLanguage={topicEditorLanguage}
            contest={selectedContest}
            onClose={() => undefined}
            onSaved={async (settings) => {
              const next = await managerApi.updateContest(
                selectedContest.id,
                settings,
              );
              onSnapshotChange(next);
              toast.show({
                title: `${topicMode ? "Topic" : "Contest"} updated`,
                description: `${settings.book.title} was saved.`,
              });
            }}
          />
          {topicMode && selectedTopic && (
            <MarketplaceMetadataSection
              recordKey={`topic:${selectedTopic.id}`}
              locale={locale}
              load={() => managerApi.loadContentV2Topic(selectedTopic.id)}
              save={async (record) => {
                if ("topicId" in record) throw new Error("Expected topic metadata.");
                const next = await managerApi.saveContentV2Topic(record);
                onSnapshotChange(next);
              }}
            />
          )}
        </AccordionGroup>
      )}
      {topicMode &&
        isContest &&
        !isV3 && contestTab === "reviews" &&
        selectedTopic && (
          <TopicReviewsManager topicId={selectedTopic.id} locale={locale} />
        )}
      {topicMode &&
        isContest &&
        !isV3 && contestTab === "dictionaries" &&
        selectedTopic?.type === "kid-learning" && (
          <>
            {topicResourceError && (
              <div className="error-banner">
                <strong>Could not load shared dictionary</strong>
                <span>{topicResourceError}</span>
              </div>
            )}
            <KidLearningDictionaryEditor
              topicId={selectedTopic.id}
              locale={locale}
              dictionary={topicDictionary}
              onSave={async (dictionary) => {
                await window.getgo.saveContentV2TopicDictionary(
                  selectedTopic.id,
                  dictionary,
                );
                setTopicDictionary(dictionary);
                toast.show({
                  title: "Shared dictionary saved",
                  description:
                    "Alphabet and spelling quizzes now use the updated concepts.",
                });
              }}
            />
          </>
        )}
      {topicMode &&
        isContest &&
        !isV3 && contestTab === "assets" &&
        selectedTopic?.type === "kid-learning" && (
          <TopicAssetsEditor topicId={selectedTopic.id} />
        )}
      {isV3
        ? <V3FolderView route={context.initialRoute} locale={locale} snapshot={snapshot} currentPath={currentV3Path}
            query={isContest ? context.quizSearchQuery : context.topicSearchQuery} recentActivity={context.recentActivity} rootRoute={rootRoute}
            onRouteChange={onRouteChange} openQuiz={openQuiz} setPage={setPage}
            onEditQuiz={isContest && selectedContest ? quiz => setQuizDialog(quiz) : undefined} />
        : renderManagerList({ ...context, isContest, topicMode } as any)}
      {isV3 && moveTopicDialogOpen && currentV3Path && <V3TopicMoveDialog
        locale={locale}
        currentPath={currentV3Path}
        loadChildren={path => window.getgo.listContentV3FolderChildren(path)}
        createFolder={(parentPath, name) => window.getgo.createContentV3Folder(parentPath, name)}
        onClose={() => setMoveTopicDialogOpen(false)}
        onMove={async destinationPath => {
          const nextPath = await window.getgo.moveContentV3Topic(currentV3Path, destinationPath);
          const next = await managerApi.loadTopicsOverview();
          onSnapshotChange(next);
          setMoveTopicDialogOpen(false);
          onRouteChange(`${rootRoute}/${nextPath.split("/").map(encodeURIComponent).join("/")}`);
          // The destination is still this topic. Keeping the topic page active
          // avoids a redundant overview reload while the route and refreshed
          // snapshot settle after the filesystem move.
          setPage({ kind: "contest", contest: page.contest });
          toast.show({ title: folderCopy.topicMoved, description: folderCopy.topicMovedDescription });
        }}
      />}
      {isV3 && folderInfoDialogOpen && currentV3Path && <V3FolderInfoDialog
        locale={locale}
        folderPath={currentV3Path}
        initial={{
          name: bothLanguages(folderTopic?.localizedTitle ?? folderTopic?.title ?? v3PathLabel(currentV3Path, v3Segments.at(-1) ?? currentV3Path)),
          description: bothLanguages(folderTopic?.localizedDescription ?? folderTopic?.description ?? ""),
          subjects: folderTopic?.subjects ?? [], grades: folderTopic?.grades ?? [],
        }}
        onClose={() => setFolderInfoDialogOpen(false)}
        onDelete={async () => {
          await window.getgo.trashContentV3Topic(currentV3Path);
          const next = await managerApi.loadTopicsOverview();
          onSnapshotChange(next);
          setFolderInfoDialogOpen(false);
          const parentPath = currentV3Path.split("/").slice(0, -1).join("/");
          const parentTopic = next.contentV2.topics.find((topic: { filePath: string }) =>
            v3TopicRelativePath(topic.filePath) === parentPath);
          setPage(parentTopic ? { kind: "contest", contest: parentTopic.id } : { kind: "contests" });
          const parent = parentPath.split("/").filter(Boolean).map(encodeURIComponent).join("/");
          onRouteChange(parent ? `${rootRoute}/${parent}` : rootRoute);
        }}
        onSave={async input => {
          await window.getgo.saveContentV3FolderInfo(currentV3Path, input);
          const next = await managerApi.loadTopicsOverview();
          onSnapshotChange(next);
          setFolderInfoDialogOpen(false);
          toast.show({ title: folderCopy.infoSaved, description: folderCopy.infoSavedDescription });
        }}
      />}
      {contestDialog === "create" && isV3 && (
        <V3TopicCreateDialog
          locale={locale}
          existingIds={snapshot.contentV2.topics.map(topic => topic.id)}
          onClose={() => setContestDialog(null)}
          onCreate={async input => {
            const order = v3FolderRows(snapshot, currentV3Path).length;
            const topic: ContentV2Topic = {
              schemaVersion: 2, id: input.id, type: "competition",
              title: { en: input.name, vi: input.name },
              description: { en: input.description, vi: input.description },
              subjects: input.subjects, grades: input.grades,
              supportedLanguages: ["en", "vi"], status: "pending", order,
              subject: input.subjects[0] ?? "mathematics", rounds: [], gradeGroups: [],
            };
            await window.getgo.createContentV3Topic(currentV3Path, topic);
            const next = await (managerApi.loadTopicsOverview?.() ?? Promise.resolve(snapshot));
            onSnapshotChange(next);
            setContestDialog(null);
            toast.show({ title: folderCopy.topicCreated,
              description: folderCopy.topicCreatedDescription.replace("{name}", input.name) });
          }}
        />
      )}
      {contestDialog && !(contestDialog === "create" && isV3) && (
        <ContestSettingsDialog
          topicMode={topicMode}
          contest={contestDialog === "create" ? undefined : contestDialog}
          onClose={() => setContestDialog(null)}
          onSaved={async (settings) => {
            const creating = contestDialog === "create";
            const next = creating
              ? await managerApi.createContest(settings)
              : await managerApi.updateContest(contestDialog.id, settings);
            onSnapshotChange(next);
            setContestDialog(null);
            toast.show({
              title: creating
                ? `${topicMode ? "Topic" : "Contest"} created`
                : `${topicMode ? "Topic" : "Contest"} updated`,
              description: `${settings.book.title} was saved.`,
            });
          }}
          onDeleted={
            contestDialog !== "create"
              ? async () => {
                  const title = contestDialog.title;
                  const next = await managerApi.deleteContest(contestDialog.id);
                  onRouteChange(rootRoute);
                  setContestDialog(null);
                  setPage({ kind: "contests" });
                  onSnapshotChange(next);
                  toast.show({
                    title: `${topicMode ? "Topic" : "Contest"} deleted`,
                    description: `${title} was moved to Trash.`,
                  });
                }
              : undefined
          }
        />
      )}
      {/* A quiz's edit drawer, opened from its row: the list stays as it is behind it, and its row shows the change. */}
      {isV3 && isContest && selectedContest && quizDialog && typeof quizDialog === "object" && quizDialog.contest === selectedContest.id && (
        <QuizCrudDialog quiz={quizDialog} contest={selectedContest} onClose={() => setQuizDialog(null)}
          onDeleted={async () => {
            await window.getgo.deleteContentV2Quiz(quizDialog.contest, quizDialog.id, "v3");
            onSnapshotChange(await managerApi.loadTopicsOverview());
            setQuizDialog(null);
          }}
          onSaved={async (input: QuizCrudInput) => {
            onSnapshotChange(await managerApi.updateQuiz(quizDialog.manifestPath, input));
            setQuizDialog(null);
            toast.show({ title: folderCopy.infoSaved, description: folderCopy.infoSavedDescription });
          }} />
      )}
      {quizDialog === "create" && isContest && selectedContest && (
        <QuizCrudDialog
          contest={selectedContest}
          defaultSupportedLanguages={selectedContest.settings.book.supportedLanguages}
          onClose={() => setQuizDialog(null)}
          onSaved={async (input: QuizCrudInput) => {
            const next = await managerApi.createQuiz(page.contest, {
              ...input,
              status: "imported",
            });
            onSnapshotChange(next);
            setQuizDialog(null);
            toast.show({
              title: "Quiz created",
              description: `${input.title} is ready to edit.`,
            });
          }}
        />
      )}
      {quizDialog === "pdf-create" && isV3 && isContest && selectedContest && (
        <PdfQuizCreateDialog
          locale={locale}
          existingIds={selectedContest.quizzes.map((quiz: { id: string }) => quiz.id)}
          onClose={() => setQuizDialog(null)}
          onCreated={async (input) => {
            await window.getgo.startDynamicQuestionAiJob({
              operation: "pdf-create",
              route: `${contestRoute(selectedContest.id).replace(/^\/topics/, "/v2/topics/content-v3")}/quizzes/${input.quizId}`,
              question: { question_no: "" },
              context: { ...input },
              instructions: "",
            });
            setQuizDialog(null);
            const copy = (locale === "vi" ? vi : en).pdfQuizCreate;
            toast.show({ title: copy.queued, description: copy.queuedDescription, variant: "success", job: true });
          }}
        />
      )}
      {migrationResults && (
        <MigrationResultsDrawer
          result={migrationResults.result}
          attempted={migrationResults.attempted}
          onClose={() => setMigrationResults(null)}
        />
      )}
    </section>
  );

}
