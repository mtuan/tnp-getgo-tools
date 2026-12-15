import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { deploymentTargetFromRoute, deploymentTargets, otherToolsNavigation, primaryNavigation, settingsNavigation, versionCounterpartRoute } from "../src/app/renderer/navigation";
import { v2DynamicQuestionEditRoute } from "../src/features/v2/domain/v2-dynamic-question-route";
import { v2StaticQuestionEditRoute } from "../src/features/v2/domain/v2-static-question-route";
import { restoredPage } from "../src/features/topics/pages/quiz-manager/shared";

test("v1 sidebar exposes Development and Deploy as separate root pages", () => {
  assert.deepEqual(deploymentTargets, ["staging", "production"]);
  assert.deepEqual(primaryNavigation.map((item) => item.id), ["development", "deploy", "jobs", "topics", "feedbacks", "payments"]);
  assert.equal(deploymentTargetFromRoute("/deploy/development"), null);
  assert.equal(deploymentTargetFromRoute("/deploy/staging?section=doctor"), "staging");
  assert.equal(deploymentTargetFromRoute("/deploy/production/"), "production");
  assert.equal(deploymentTargetFromRoute("/v2/deploy/staging"), "staging");
  assert.equal(deploymentTargetFromRoute("/v2/deploy/production/"), "production");
  assert.equal(deploymentTargetFromRoute("/v2/environments/development"), "development");
  assert.equal(deploymentTargetFromRoute("/v2/environments/production"), "production");
  assert.equal(deploymentTargetFromRoute("/v2/environments/production/IKMC/cadet"), "production");
  assert.equal(deploymentTargetFromRoute("/deploy"), null);
  assert.equal(deploymentTargetFromRoute("/deploy/unknown"), null);
});

test("sidebar groups secondary tools and keeps Settings last", () => {
  assert.deepEqual(otherToolsNavigation.map((item) => item.id), [
    "amc-import",
    "image-pdf",
    "screenshots",
    "avatar-sets",
    "access",
    "members",
    "safe-words",
  ]);
  assert.deepEqual(settingsNavigation.map((item) => item.id), ["settings"]);
  assert.equal(new Set([...primaryNavigation, ...otherToolsNavigation, ...settingsNavigation].map((item) => item.id)).size, 14);
});

test("route header switches between matching v1 and v2 pages", () => {
  assert.equal(versionCounterpartRoute("/topics/math/quizzes/q1?tab=compare"), "/v2/topics/content/math/quizzes/q1?tab=compare");
  assert.equal(versionCounterpartRoute("/v2/environments/development"), "/deploy/staging");
  assert.equal(versionCounterpartRoute("/amc-import"), "/v2/import/pdf");
  assert.equal(versionCounterpartRoute("/v2/import/images"), "/image-pdf");
  assert.equal(versionCounterpartRoute("/deploy?tab=builds"), "/v2/web?tab=builds");
  assert.equal(versionCounterpartRoute("/v2/web"), "/development");
  assert.equal(versionCounterpartRoute("/v2/web/deployment"), "/deploy");
  assert.equal(versionCounterpartRoute("/settings"), "/v2/configs");
  assert.equal(versionCounterpartRoute("/v2/configs"), "/settings");
  assert.equal(versionCounterpartRoute("/topics/math/quizzes/q1"), "/v2/topics/content/math/quizzes/q1");
  assert.equal(versionCounterpartRoute("/v2/topics/content/math"), "/topics/math");
  assert.equal(versionCounterpartRoute("/v2/topics/access"), "/topics");
});

test("v2 dynamic question editing owns a dedicated page route", () => {
  assert.deepEqual(
    v2DynamicQuestionEditRoute(
      "/v2/topics/content/maths/quizzes/quiz-1/q3/dynamic",
    ),
    { topicId: "maths", quizId: "quiz-1", question: "q3" },
  );
  assert.equal(
    v2DynamicQuestionEditRoute(
      "/v2/topics/content/maths/quizzes/quiz-1/questions/3?tab=dynamic",
    ),
    null,
  );
  assert.deepEqual(v2DynamicQuestionEditRoute(
    "/v2/topics/content-v3/IKMC/ikmc-main-ecolier/quizzes/quiz-1/q3/dynamic",
  ), { dataset: "v3", topicId: "ikmc-main-ecolier", quizId: "quiz-1", question: "q3" });
});

test("dynamic editor ranges include callback bodies after leading generated comments", () => {
  const advancedEditor = readFileSync(
    new URL("../src/features/quiz-editor/components/AdvancedQuestionEditor.tsx", import.meta.url),
    "utf8",
  );
  assert.match(advancedEditor, /fieldStartLineNumber = isolatedSource\.slice\(0, fieldOffset\)\.split\("\\n"\)\.length/);
  assert.match(advancedEditor, /section\.editableEndLineNumber - fieldStartLineNumber \+ 1/);
  assert.doesNotMatch(advancedEditor, /section\.editableEndLineNumber - section\.startLineNumber/);
});

test("v2 static question editing owns a dedicated page route", () => {
  assert.deepEqual(
    v2StaticQuestionEditRoute(
      "/v2/topics/content/maths/quizzes/quiz-1/q3/static",
    ),
    { topicId: "maths", quizId: "quiz-1", question: "q3" },
  );
  assert.equal(
    v2StaticQuestionEditRoute(
      "/v2/topics/content/maths/quizzes/quiz-1/questions/q3?tab=static",
    ),
    null,
  );
  assert.deepEqual(v2StaticQuestionEditRoute(
    "/v2/topics/content-v3/IKMC/ikmc-main-ecolier/quizzes/quiz-1/q3/static",
  ), { dataset: "v3", topicId: "ikmc-main-ecolier", quizId: "quiz-1", question: "q3" });
});

test("v3 manager restores topics from their content-v3 relative path", () => {
  const snapshot = {
    contests: [{ id: "ikmc-main-ecolier" }],
    quizzes: [],
    contentV2: { topics: [{ id: "ikmc-main-ecolier", filePath: "/repo/content-v3/IKMC/ikmc-main-ecolier/manifest.json" }], questions: [] },
  } as never;
  assert.deepEqual(
    restoredPage(snapshot, "/topics/IKMC/ikmc-main-ecolier", "topics", "v2", "v3").page,
    { kind: "contest", contest: "ikmc-main-ecolier" },
  );
});

test("v3 folder navigation passes the active relative path to the shared folder table", () => {
  const manager = readFileSync(new URL("../src/features/topics/pages/QuizManager.tsx", import.meta.url), "utf8");
  const page = readFileSync(new URL("../src/features/topics/pages/quiz-manager/ManagerPage.tsx", import.meta.url), "utf8");
  assert.match(manager, /return renderManagerPage\(\{[\s\S]*requestedV3Path,/);
  assert.match(page, /topicRelativePath \?\? requestedV3Path \?\? ""/);
});

test("v3 browser back synchronizes manager state before route effects can restore the old topic", () => {
  const manager = readFileSync(new URL("../src/features/topics/pages/QuizManager.tsx", import.meta.url), "utf8");
  assert.match(manager, /incoming\?\.page\.kind === "contests"[\s\S]*setPage\(incoming\.page\);[\s\S]*return;/);
  assert.match(manager, /incoming\?\.page\.kind === "contest"[\s\S]*page\.contest !== incoming\.page\.contest/);
  assert.match(manager, /incoming\?\.page\.kind === "quiz"[\s\S]*page\.quiz\.key !== incoming\.page\.quiz\.key[\s\S]*setPage\(incoming\.page\);[\s\S]*return;/);
  assert.match(manager, /setReviewQuestionInRoute\(Boolean\(incoming\.reviewQuestionNo\)\);[\s\S]*return;/);
  assert.match(manager, /singleQuestionTab\s*&& reviewQuestionInRoute \? questionRecords\[compareQuestionIndex\]\?\.question_no/);
});

test("topic hydration rejects an overview response before it can replace one V3 topic", () => {
  const manager = readFileSync(new URL("../src/features/topics/pages/ContentV2QuizManager.tsx", import.meta.url), "utf8");
  assert.match(manager, /routeData\.content\.topics\.find\(\(topic\) => topic\.id === topicId\)/);
  assert.match(manager, /Topic response mismatch: expected/);
  assert.doesNotMatch(manager, /topic\.id === topicId \? routeData\.content\.topics\[0\]/);
});

test("v3 topic headers prefer the localized topic title over the folder id", () => {
  const page = readFileSync(new URL("../src/features/topics/pages/quiz-manager/ManagerPage.tsx", import.meta.url), "utf8");
  assert.match(page, /localizedText\(topic\.localizedTitle \?\? topic\.title, locale\)/);
  assert.match(page, /isV3 \? v3PathLabel\(currentV3Path,/);
});

test("v2 contest question routes use the canonical review detail page", () => {
  const snapshot = {
    contests: [{ id: "maths" }],
    quizzes: [{
      id: "quiz-1",
      key: "maths/quiz-1",
      contest: "maths",
      type: "contest",
    }],
    contentV2: {
      questions: [{ topicId: "maths", quizId: "quiz-1", id: "q3", order: 2 }],
    },
  } as never;
  const restored = restoredPage(
    snapshot,
    "/topics/maths/quizzes/quiz-1/q3",
    "topics",
    "v2",
  );
  assert.equal(restored.standaloneReview, true);
  assert.equal(restored.quizTab, "review");
  assert.equal(restored.questionNo, null);
  assert.equal(restored.reviewQuestionNo, "3");

  const legacy = restoredPage(
    snapshot,
    "/topics/maths/quizzes/quiz-1/questions/q3?tab=dynamic",
    "topics",
    "v1",
  );
  assert.equal(legacy.standaloneReview, false);
  assert.equal(legacy.questionTab, "dynamic");
  assert.equal(legacy.questionNo, "3");
});

test("v2 topics owns its landing route and detailed workspace", () => {
  const app = readFileSync(new URL("../src/app/renderer/App.tsx", import.meta.url), "utf8");
  const sidebar = readFileSync(new URL("../src/app/renderer/SidebarNavigation.tsx", import.meta.url), "utf8");
  const page = readFileSync(new URL("../src/features/v2/pages/V2TopicsPage.tsx", import.meta.url), "utf8");
  assert.match(app, /pathname === "\/v2\/topics" \|\| pathname\.startsWith\("\/v2\/topics\/"\)/);
  assert.match(app, /<V2TopicsPage locale=\{settings\.locale\} environment=\{settings\.environment\} onNavigate=\{goToRoute\}/);
  assert.match(app, /view === "v2-topics" && v2TopicsWorkspace/);
  assert.doesNotMatch(app, /url\.pathname\.startsWith\("\/v2\/topics"\).*environments\/development/);
  assert.match(sidebar, /route: "\/v2\/topics\/content"/);
  assert.match(sidebar, /route: "\/v2\/topics\/access"/);
  assert.match(sidebar, /sidebar-platform-group sidebar-expandable-group/);
  assert.match(sidebar, /\{!collapsed && <ChevronDown/);
  assert.match(page, /loadContentV2Route/);
  assert.match(page, /MarketplaceAccessManager/);
  assert.match(page, /cachedContentV2Overview/);
  const shared = readFileSync(new URL("../src/features/topics/pages/quiz-manager/shared.tsx", import.meta.url), "utf8");
  const overview = readFileSync(new URL("../src/features/topics/pages/quiz-manager/QuizOverviewPage.tsx", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../src/renderer/styles.css", import.meta.url), "utf8");
  assert.match(shared, /requestedQuizTab === "compare"[\s\S]*\? "review"/);
  assert.match(overview, /id: "review" as const/);
  assert.match(overview, /quiz\.type === "contest"[\s\S]*id: "review" as const/);
  assert.match(overview, /hasSourcePdf=\{quiz\.hasSourcePdf\}/);
  const review = readFileSync(new URL("../src/features/topics/pages/quiz-manager/QuizCompareTab.tsx", import.meta.url), "utf8");
  const staticReview = readFileSync(new URL("../src/features/topics/pages/quiz-manager/QuizStaticReviewPanel.tsx", import.meta.url), "utf8");
  const staticAiTurns = readFileSync(new URL("../src/features/topics/pages/quiz-manager/QuestionAiConversation.tsx", import.meta.url), "utf8");
  const dynamicReview = readFileSync(new URL("../src/features/topics/pages/quiz-manager/QuizDynamicReviewPanel.tsx", import.meta.url), "utf8");
  const inlinePreview = readFileSync(new URL("../src/features/topics/pages/quiz-manager/QuestionInlinePreviewEditor.tsx", import.meta.url), "utf8");
  const manager = readFileSync(new URL("../src/features/topics/pages/QuizManager.tsx", import.meta.url), "utf8");
  const quizPage = readFileSync(new URL("../src/features/topics/pages/quiz-manager/QuizPage.tsx", import.meta.url), "utf8");
  const dialog = readFileSync(new URL("../src/features/topics/components/V3TopicMoveDialog.tsx", import.meta.url), "utf8");
  const editorTabs = readFileSync(new URL("../src/features/quiz-editor/components/QuestionEditorTabs.tsx", import.meta.url), "utf8");
  const advancedEditor = readFileSync(new URL("../src/features/quiz-editor/components/AdvancedQuestionEditor.tsx", import.meta.url), "utf8");
  const dynamicQuestionAi = readFileSync(new URL("../src/features/quiz-editor/components/DynamicQuestionAi.tsx", import.meta.url), "utf8");
  const sharedAiConversation = readFileSync(new URL("../src/features/ai/components/QuestionAiConversation.tsx", import.meta.url), "utf8");
  const dynamicEditPage = readFileSync(new URL("../src/features/v2/pages/V2DynamicQuestionEditPage.tsx", import.meta.url), "utf8");
  const staticEditPage = readFileSync(new URL("../src/features/v2/pages/V2StaticQuestionEditPage.tsx", import.meta.url), "utf8");
  const questionEditLoader = readFileSync(new URL("../src/features/v2/pages/load-v2-question-edit.ts", import.meta.url), "utf8");
  const staticComparisonEditor = readFileSync(new URL("../src/features/quiz-editor/components/StaticQuestionComparisonEditor.tsx", import.meta.url), "utf8");
  const questionPreview = readFileSync(new URL("../src/shared/ui/QuestionPreview.tsx", import.meta.url), "utf8");
  const contentV2Manager = readFileSync(new URL("../src/features/topics/pages/ContentV2QuizManager.tsx", import.meta.url), "utf8");
  assert.match(review, /panel-count-\$\{panelCount\}/);
  assert.doesNotMatch(review, /ControlGroup|visiblePanels|togglePanel/);
  assert.doesNotMatch(review, /ImagePlus|onImageClick=/);
  assert.match(staticReview, /<QuestionInlinePreviewEditor/);
  assert.match(inlinePreview, /editor=\{\{/);
  assert.doesNotMatch(staticReview, /StaticQuestionEditor/);
  assert.match(staticReview, /className="question-ai-chat" presentation="drawer"/);
  assert.match(staticReview, /onClick=\{\(\) => onAdvancedEdit\(draft\)\}/);
  assert.match(staticReview, /discardInlineEdit/);
  assert.match(staticReview, /saveInlineEdit/);
  assert.doesNotMatch(staticReview, /name: "updateText", type: "toggle"/);
  assert.match(staticReview, /canSubmit=\{Boolean\(aiOptions\.solveQuestion \|\| aiOptions\.updateText \|\| aiOptions\.fixImages \|\| commandText\.trim\(\) \|\| attachments\.length\)\}/);
  assert.match(staticReview, /const reviseText = updateText === true \|\| \(!solveQuestion && !fixImages && Boolean\(instructions\)\)/);
  assert.match(staticReview, /setAiOptions\(\{ comment: "" \}\)/);
  assert.match(staticReview, /<QuestionAiConversation/);
  assert.match(staticReview, /ai\/components\/QuestionAiConversation/);
  assert.match(dynamicQuestionAi, /ai\/components\/QuestionAiConversation/);
  assert.match(sharedAiConversation, /useConversationComposerNavigation/);
  assert.match(sharedAiConversation, /ConversationCommandSuggestions/);
  assert.match(sharedAiConversation, /!event\.shiftKey/);
  assert.match(sharedAiConversation, /onStop/);
  assert.match(staticAiTurns, /QuestionAiProcessingTime/);
  assert.match(dynamicQuestionAi, /QuestionAiProcessingTime/);
  assert.match(inlinePreview, /onSetCorrectChoice/);
  assert.match(inlinePreview, /onSetOtherChoice/);
  assert.match(dynamicReview, /<ui\.ActionMenu[\s\S]*triggerIcon=\{<Pencil size=\{16\} \/>\}/);
  assert.match(dynamicReview, /id: "quick"[\s\S]*onSelect: beginInlineEdit/);
  assert.match(dynamicReview, /id: "advanced"[\s\S]*onSelect: onEdit/);
  assert.match(advancedEditor, /<QuestionMatchIndicator[\s\S]*onClick=\{originalContentMatch \? \(\) => setComparisonOpen\(true\)/);
  assert.match(advancedEditor, /comparisonOpen && originalContentMatch && <QuestionMatchDetailsDialog/);
  assert.match(dynamicReview, /id: "ai"[\s\S]*setRegenerateRequest/);
  assert.match(dynamicReview, /id: "reflect"[\s\S]*reflectStatic\(\)/);
  assert.match(dynamicReview, /id: "reset"[\s\S]*reset\(\)/);
  assert.match(dynamicReview, /codeDraft[\s\S]*onSaveDraft/);
  assert.match(dynamicReview, /<QuestionInlinePreviewEditor/);
  assert.match(dynamicReview, /questionContentMatchResult\(draftPreview\.question, staticQuestion/);
  assert.match(dynamicReview, /<QuestionMatchIndicator[\s\S]*result=\{displayedMatch\}[\s\S]*onClick=/);
  assert.match(dynamicReview, /<QuestionMatchDetailsDialog/);
  assert.match(
    dynamicReview,
    /question-match-title[\s\S]*copy\.dynamicQuestion[\s\S]*QuestionMatchIndicator[\s\S]*question-preview-actions/,
  );
  assert.match(review, /generatedMode: "original"/);
  assert.match(review, /questionContentMatchResult\(/);
  assert.doesNotMatch(dynamicReview, /DialogFrame|AdvancedQuestionEditor/);
  assert.match(review, /onEditDynamicQuestion\(activePreview\.record\)/);
  assert.match(review, /onAdvancedEdit=\{onEditStaticQuestion\}/);
  assert.match(overview, /version === "v2"[\s\S]*\$\{encodeURIComponent\(questionRouteId\(record\)\)\}\/static/);
  assert.match(shared, /export function openStaticQuestionEditor[\s\S]*setDraft\(structuredClone\(record\)\)[\s\S]*setTab\("static"\)[\s\S]*setQuestion/);
  assert.doesNotMatch(manager, /static-questions\/\$\{encodeURIComponent\(pendingQuestionNo\)\}\/edit/);
  assert.match(overview, /version === "v2"[\s\S]*\$\{encodeURIComponent\(questionRouteId\(record\)\)\}\/dynamic/);
  assert.match(overview, /setQuestionEditorTab\("dynamic"\);[\s\S]*setPendingQuestionNo\(String\(record\.question_no\)\)/);
  assert.match(dynamicEditPage, /copy\.verifyDynamicQuestion/);
  assert.match(dynamicEditPage, /persist\(!dynamicReviewed, false\)/);
  assert.match(dynamicEditPage, /setDraft\(structuredClone\(saved\)\);[\s\S]*if \(requireDirty\)[\s\S]*setOriginalPreviewRevision\(\(current\) => current \+ 1\)/);
  assert.match(dynamicEditPage, /resetChangedQuestionReviewStages\(current, next\)/);
  assert.match(dynamicEditPage, /onToggleStaticReviewed=\{\(\) => \{[\s\S]*saveStatic\(draft, !draft\.reviewStages\?\.static\)/);
  assert.doesNotMatch(dynamicEditPage, /navigation=\{<ui\.QuestionNavigator/);
  assert.match(
    dynamicEditPage,
    /persist\(!dynamicReviewed, false\)[\s\S]*<ui\.QuestionNavigator/,
  );
  assert.match(dynamicEditPage, /items=\{loaded\.navigationItems \?\? \[\]\}/);
  assert.match(dynamicEditPage, /\$\{encodeURIComponent\(questionId\)\}\/dynamic/);
  assert.match(dynamicEditPage, /breadcrumbs=\{loaded\.breadcrumbs\}/);
  assert.match(dynamicEditPage, /title=\{copy\.dynamicEditPageTitle\}/);
  assert.match(dynamicEditPage, /loadV2QuestionEdit\(/);
  assert.match(dynamicEditPage, /dirty && !window\.confirm\(copy\.dynamicNavigateUnsaved\)/);
  assert.doesNotMatch(dynamicEditPage, /setLoaded\(null\)/);
  assert.doesNotMatch(dynamicEditPage, /setDraft\(null\)/);
  assert.match(questionEditLoader, /localizedText\(topicSummary\.localizedTitle \?\? topicSummary\.title, locale\)/);
  assert.match(questionEditLoader, /reviewed: navigationQuestion\?\.type === "competition-question"[\s\S]*navigationQuestion\.reviewStages\?\.\[stage\]/);
  assert.match(questionEditLoader, /onClick: \(\) => onNavigate\(detailRoute\)/);
  assert.match(dynamicEditPage, /disabled=\{saving \|\| loadingQuestion\}/);
  assert.match(dynamicEditPage, /className="quiz-compare-page-header"/);
  assert.match(dynamicEditPage, /copy\.verifiedAction : copy\.verifyAction/);
  assert.match(dynamicEditPage, /color=\{dynamicReviewed \? "success" : "neutral"\}/);
  assert.match(dynamicEditPage, />\{embedded \? undefined : copy\.discardAction\}<\/ui\.Button>/);
  assert.match(dynamicEditPage, />\{embedded \? undefined : copy\.saveAction\}<\/ui\.Button>/);
  assert.match(dynamicEditPage, /await resetDynamicReviewDraft\(draft\)/);
  assert.match(dynamicEditPage, />\{embedded \? undefined : copy\.resetCodeAction\}<\/ui\.Button>/);
  assert.match(dynamicEditPage, /aiPromptless/);
  assert.match(
    dynamicEditPage,
    /aiLeadingActions=\{embedded \? undefined : resetAction\}[\s\S]*dynamicHeaderActions=\{embedded[\s\S]*resetAction[\s\S]*QuizReviewToggle[\s\S]*aiTrailingActions=\{<>[\s\S]*copy\.discardAction[\s\S]*copy\.saveAction/,
  );
  assert.match(dynamicQuestionAi, /\{!promptless && <textarea/);
  assert.doesNotMatch(dynamicQuestionAi, /const regenerationIntent = promptless \|\|/);
  assert.match(dynamicQuestionAi, /<PromptlessDynamicAiAction locale=\{locale\}/);
  assert.match(dynamicQuestionAi, /const FormElement = withinForm \|\| promptless \? "div" : "form"/);
  assert.match(dynamicQuestionAi, /if \(requestInFlight\.current \|\| discardingDraft\) return/);
  assert.match(dynamicQuestionAi, /requestInFlight\.current = true/);
  assert.match(dynamicQuestionAi, /hasLastResult=\{Boolean\(lastAttemptError \|\| hasStoredResult\)\}/);
  const promptlessAi = readFileSync(new URL("../src/features/quiz-editor/components/PromptlessDynamicAiAction.tsx", import.meta.url), "utf8");
  assert.match(promptlessAi, /<ui\.Form/);
  assert.match(promptlessAi, /autoCompact: true/);
  assert.match(promptlessAi, /maxLines: 6/);
  assert.match(promptlessAi, /hasLastResult && <ui\.Button[\s\S]*copy\.lastResult/);
  assert.match(dynamicQuestionAi, /record\.aiResponse \|\| record\.aiFixHistory\?\.length/);
  assert.match(dynamicQuestionAi, /editorCopy\.lastAiResult/);
  assert.match(dynamicQuestionAi, /!conversation && \(lastAttemptError \|\| hasStoredResult\) &&/);
  assert.match(dynamicQuestionAi, /lastAttemptError \|\| hasStoredResult/);
  assert.match(dynamicQuestionAi, /<QuestionAiResultDialog[\s\S]*error=\{lastAttemptError\.message\} detail=\{lastAttemptError\.detail\}/);
  assert.match(dynamicQuestionAi, /lastAiAttemptStorageKey\(context, record\.question_no\)/);
  assert.match(dynamicQuestionAi, /loadLastAiAttempt\(attemptStorageKey\)/);
  assert.match(dynamicQuestionAi, /saveLastAiAttempt\(attemptStorageKey, failedAttempt\)/);
  assert.match(dynamicQuestionAi, /requestInstructions/);
  assert.match(dynamicQuestionAi, /retryLastAttempt/);
  assert.match(dynamicQuestionAi, /onRetry=\{retryLastAttempt\}/);
  assert.match(dynamicQuestionAi, /class AiSourceSyntaxError extends Error/);
  assert.match(dynamicQuestionAi, /formatDynamicCodeExpression\(source\)/);
  assert.match(dynamicQuestionAi, /formatSnippet\(`\(\$\{source\}\)`\)[\s\S]*replace\(\/\^;\\s\*\//);
  assert.match(dynamicQuestionAi, /numberedSource\(source\.trim\(\)\)/);
  assert.match(dynamicQuestionAi, /generationErrorDetail\(cause, \{/);
  assert.match(dynamicQuestionAi, /getTemplateEditorSectionsRecovering\(source\)/);
  assert.match(dynamicQuestionAi, /onRegenerate=\{\(\) => void submit\(undefined, true\)\}/);
  assert.match(quizPage, /renderQuizOverview\(\{[\s\S]*setPendingQuestionNo,/);
  assert.match(quizPage, /renderQuizOverview\(\{[\s\S]*setQuestionEditorTab,/);
  assert.match(editorTabs, /<AdvancedQuestionEditor[\s\S]*layout="comparison"/);
  assert.match(advancedEditor, /compareCopy\.dynamicPanel/);
  assert.match(
    advancedEditor,
    /question-match-title[\s\S]*compareCopy\.dynamicPanel[\s\S]*QuestionMatchIndicator[\s\S]*meta=/,
  );
  assert.match(advancedEditor, /compareCopy\.staticPanel/);
  assert.match(app, /const V2StaticQuestionEditPage = lazy/);
  assert.match(app, /v2StaticQuestionEdit/);
  assert.match(app, /<V2StaticQuestionEditPage/);
  assert.match(staticEditPage, /loadV2QuestionEdit\([\s\S]*stage: "static"/);
  assert.match(staticEditPage, /questionService\.generateDynamic\([\s\S]*true/);
  assert.match(staticEditPage, /<StaticQuestionComparisonEditor/);
  assert.match(staticEditPage, /\$\{encodeURIComponent\(questionId\)\}\/static/);
  assert.match(staticComparisonEditor, /static-question-comparison-layout/);
  assert.match(staticComparisonEditor, /showPreview=\{false\}/);
  assert.match(staticComparisonEditor, /copy\.staticPanel/);
  assert.match(staticComparisonEditor, /copy\.dynamicPanel/);
  assert.match(staticComparisonEditor, /questionContentMatchResult/);
  assert.doesNotMatch(advancedEditor, /layout === "comparison" && <header className="advanced-question-column-header"/);
  assert.match(advancedEditor, /actionsAlwaysVisible=\{layout !== "comparison"\}/);
  assert.match(advancedEditor, /actions=\{layout !== "comparison" \? \(/);
  assert.match(advancedEditor, /<QuizCodeEditor[\s\S]{0,240}autoHeight/);
  assert.doesNotMatch(advancedEditor, /style=\{layout === "comparison" \? \{ height: field\.editorHeight/);
  assert.match(advancedEditor, /void generate\(layout === "comparison"\)/);
  assert.match(styles, /\.advanced-question-layout\.is-comparison-layout \.advanced-question-editor-panel\.open \.ui-accordion-region \{[\s\S]*display: block;[\s\S]*transition: none;/);
  assert.match(styles, /\.advanced-question-layout\.is-comparison-layout > \.advanced-question-editors \{[\s\S]*grid-auto-rows: max-content;[\s\S]*align-content: start;/);
  assert.doesNotMatch(
    advancedEditor,
    /question=\{questionService\.loadStatic\(record\)\.question\}[\s\S]{0,240}(?:choiceLayout="horizontal"|density="compact")/,
  );
  assert.match(advancedEditor, /questionService\.loadStatic\(record\)\.question/);
  assert.match(staticReview, /<ui\.QuestionReviewPreview/);
  assert.match(questionPreview, /hasMath && !editing[\s\S]*<MathText value=\{value\} markdown/);
  assert.match(questionPreview, /onFocus=\{\(\) => setEditing\(true\)\}/);
  assert.match(questionPreview, /if \(hasMath\) setEditing\(false\)/);
  assert.match(advancedEditor, /layout === "comparison" \? QuestionReviewPreview : QuestionPreview/);
  assert.match(advancedEditor, /<QuestionReviewPreview\s+question=\{staticQuestion\}/);
  assert.match(manager, /searchParams\.get\("question"\)/);
  assert.match(manager, /\?tab=\$\{page\.quiz\.type === "alphabet" \? alphabetEditorTab : questionEditorTab\}/);
  assert.match(dynamicEditPage, /<AdvancedQuestionEditor[\s\S]*layout="comparison"/);
  assert.match(dynamicEditPage, /key=\{embedded \? loaded\.manifestPath : \x60\$\{loaded\.manifestPath\}:\$\{loaded\.stored\.id\}\x60\}/);
  assert.match(dynamicEditPage, /includeNavigation: !embedded/);
  assert.match(dynamicEditPage, /if \(!loaded \|\| !draft \|\| !embedded && switchingQuestion\)/);
  assert.match(advancedEditor, /generation !== previewGenerationRef\.current/);
  assert.match(
    readFileSync(new URL("../src/features/quiz-editor/components/QuizCodeEditor.tsx", import.meta.url), "utf8"),
    /const userQbAccess = \/\\bQB\\s\*\\\.\//,
  );
  assert.match(dynamicEditPage, /setOriginalPreviewRevision\(\(current\) => current \+ 1\)/);
  assert.match(dynamicEditPage, /originalPreviewRevision=\{originalPreviewRevision\}/);
  assert.doesNotMatch(advancedEditor, /onPreviewImageClick|onImageClick=|imageActionLabel=/);
  assert.doesNotMatch(dynamicEditPage, /setPreviewImageReference|PdfExtractedImagePickerDialog|replaceDynamicQuestionAssetReference/);
  assert.match(dynamicEditPage, /codeRevision=\{originalPreviewRevision\}/);
  assert.match(advancedEditor, /<DynamicQuestionAi[\s\S]*onApply=/);
  assert.match(
    advancedEditor,
    /const applyAiChanges = \(next:[\s\S]*latestRecordRef\.current = next;[\s\S]*onChange\(next\);[\s\S]*generate\(true\)/,
  );
  assert.match(dynamicQuestionAi, /if \(version !== requestVersion\.current\) return;\s+onApply\(draft\)/);
  assert.doesNotMatch(dynamicQuestionAi, /applyRejectedFix|ProtectedQuestionConflict/);
  assert.match(dynamicQuestionAi, /writePreference\(conversationKey, turns\)/);
  assert.match(dynamicEditPage, /setDraft\(structuredClone\(beforeAiDraft \?\? initialDraft!/);
  assert.match(contentV2Manager, /const formattedQuestion = await formatQuestionCode\(question\)/);
  assert.match(contentV2Manager, /fromManagerQuestion\(stored, formattedQuestion, compiledJs\)/);
  assert.doesNotMatch(dynamicEditPage, /QuestionEditorTabs|questionEditorTab/);
  assert.match(app, /v2DynamicQuestionEdit[\s\S]*<V2DynamicQuestionEditPage/);
  assert.match(app, /<RouteHeaderPortalProvider[\s\S]*enabled=\{isV2Route\}/);
  assert.match(app, /<div className="v2-route-header-slot" ref=\{setRouteHeaderTarget\} \/>/);
  assert.match(app, /routeHistory\.current = \[\];[\s\S]*historyCleared: true/);
  assert.match(app, /disabled=\{routeHistory\.current\.length === 0 && !canNavigateBack && !parentRouteFor\(currentRoute\)\}/);
  assert.match(app, /if \(routeHistory\.current\.length > 0\)[\s\S]*goBack\(\);[\s\S]*quizBackAction\.current\?\.\(\)/);
  assert.match(app, /onClick=\{handleBack\}/);
  assert.match(app, /isCanonicalV2QuestionDetailRedirect\(currentRoute, nextRoute\)/);
  assert.match(manager, /&question=\$\{encodeURIComponent\(String\(reviewQuestion\)\)\}/);
  assert.match(manager, /\$\{encodeURIComponent\(reviewQuestionRouteId\)\}/);
  assert.match(manager, /restoredPage\(snapshot, initialRoute, routeMode, version, dataset\)/);
  assert.match(dynamicEditPage, /encodeURIComponent\(loaded\.stored\.id\)/);
  assert.doesNotMatch(dynamicEditPage, /\?tab=review/);
  assert.match(overview, /setStandaloneReview\(true\)[\s\S]*setQuizTab\("review"\)/);
  assert.match(overview, /!standaloneReview && <Tabs<QuizDetailTab>/);
  assert.match(manager, /singleQuestionTab && restored\.reviewQuestionNo && !questionRecords\.length/);
  assert.match(manager, /setCompareQuestionIndex\(reviewIndex\)[\s\S]*setQuestionRecords\(records\)/);
  assert.match(shared, /: quizTab === "review" \|\| quizTab === "dynamic" \? url\.searchParams\.get\("question"\) : null/);
  assert.match(shared, /const isStandaloneReview = isCanonicalQuestionRoute[\s\S]*isLegacyQuestionRoute && parts\[questionIndex \+ 1\] === "review"/);
  assert.match(dynamicReview, /heading=\{copy\.questionLabel/);
  const enLocale = readFileSync(new URL("../src/shared/localization/en.json", import.meta.url), "utf8");
  assert.match(enLocale, /"sourceQuestion": "Source"/);
  assert.match(enLocale, /"staticQuestion": "Static"/);
  assert.match(enLocale, /"dynamicQuestion": "Dynamic"/);
  assert.match(enLocale, /"dynamicEditPageTitle": "Dynamic"/);
  assert.doesNotMatch(enLocale, /"sourceQuestion": "1\./);
  assert.match(styles, /\.quiz-review-panel > header\s*\{[^}]*height:\s*52px/s);
  assert.match(styles, /\.question-preview\.is-density-compact \.question-preview-choices > \.is-correct\s*\{[^}]*background:\s*#ecfdf5/s);
  assert.match(styles, /\.getgo-text-preserve-lines\s*\{[^}]*white-space:\s*pre-wrap/s);
  assert.doesNotMatch(styles, /\.getgo-markdown \.getgo-text-preserve-lines\s*\{[^}]*white-space:\s*normal/s);
  assert.match(styles, /\.getgo-markdown li\s*\{[^}]*white-space:\s*normal/s);
  assert.match(styles, /\.getgo-markdown li > p\s*\{[^}]*display:\s*inline/s);
  assert.match(styles, /\.advanced-question-layout\.is-comparison-layout\s*\{[^}]*grid-template-columns:\s*minmax\(0, 2fr\) repeat\(2, minmax\(0, 1fr\)\)/s);
  assert.match(styles, /\.ai-generator-form textarea\s*\{[^}]*margin:\s*0/s);
  assert.match(styles, /--routebar-height:\s*48px/);
  assert.match(styles, /\.crud-layer\s*\{[^}]*inset:\s*var\(--routebar-height\) 0 0/s);
  assert.match(styles, /\.processing-overlay\s*\{[^}]*inset:\s*var\(--routebar-height\) 0 0/s);
  assert.match(styles, /\.contest-detail-tabs\.is-compare\s*\{[^}]*margin-bottom:\s*12px/s);
  assert.match(styles, /\.editor-page:has\(\.quiz-review-workspace\)\s*\{[^}]*height:\s*100%[^}]*flex-direction:\s*column/s);
  assert.match(styles, /\.quiz-review-workspace\s*\{[^}]*padding-bottom:\s*12px/s);
  assert.match(styles, /\.quiz-review-panels\s*\{[^}]*height:\s*auto[^}]*min-height:\s*0/s);
  assert.match(styles, /\.quiz-review-panel-content\s*\{[^}]*overflow-x:\s*hidden[^}]*overflow-y:\s*auto[^}]*overscroll-behavior:\s*contain/s);
  assert.match(styles, /\.advanced-question-layout\.is-comparison-layout > \.advanced-question-sidebar\s*\{[^}]*scrollbar-gutter:\s*auto/s);
  assert.match(styles, /\.question-preview-params\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/s);
  assert.match(styles, /\.question-preview-params > code\s*\{[^}]*white-space:\s*pre-wrap[^}]*overflow-wrap:\s*anywhere/s);
  assert.doesNotMatch(page, /V2ActionList|V2ActionRow/);
  assert.doesNotMatch(page, /\/v2\/import\//);
  assert.match(app, /legacyTopicsRouteFromV2/);
  assert.match(app, /v2TopicsRouteFromLegacy/);
  assert.match(app, /if \(nextRoute === currentRoute && !options\?\.reopen\)/);
  assert.match(app, /setRouteRequest\(\(request\) => \(\{ route: nextRoute, key: request\.key \+ \(options\?\.reopen \? 1 : 0\) \}\)\)/);
});

test("v2 adopts the reference shell without replacing the v1 header path", () => {
  const app = readFileSync(new URL("../src/app/renderer/App.tsx", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../src/renderer/styles.css", import.meta.url), "utf8");
  const scalePreference = readFileSync(new URL("../src/features/settings/domain/interface-scale-preference.ts", import.meta.url), "utf8");
  const filesystemManager = readFileSync(new URL("../src/features/topics/pages/FilesystemContentV2Manager.tsx", import.meta.url), "utf8");
  assert.match(app, /isV2Route \? "v2-app-shell"/);
  assert.match(app, /isV2Route \? "v2-app-header" : settings\.environment === "production" \? "production-header"/);
  assert.match(styles, /\.v2-app-shell\s*\{[^}]*--topbar-height:\s*68px[^}]*grid-template-rows:\s*var\(--routebar-height\) var\(--topbar-height\) minmax\(0, 1fr\)/s);
  assert.match(styles, /\.v2-app-shell \.v2-app-header\s*\{[^}]*grid-column:\s*1 \/ -1/s);
  assert.match(app, /<div className="v2-route-header-slot" ref=\{setRouteHeaderTarget\} \/>/);
  assert.match(styles, /\.topbar\.production-header\s*\{/);
  assert.match(app, /<InterfaceScaleMenu[\s\S]*onVersionChange=\{\(\) => goToRoute\(versionCounterpartRoute\(currentRoute\)\)\}/);
  assert.match(app, /async function changeLocale[\s\S]*setSettings\(\(current\) => \(\{ \.\.\.current, locale \}\)\);[\s\S]*await window\.getgo\.setLocale\(locale\)/);
  assert.match(app, /localeChangeId\.current/);
  assert.doesNotMatch(app, /className="route-common-action route-version-switch-icon"/);
  assert.doesNotMatch(app, /className="route-locale-toggle"/);
  assert.match(app, /!isV2Route && <div className="top-actions">/);
  assert.match(app, /!isV2Route && <div className="brand">/);
  assert.match(app, /isV2Route \? "v2-sidebar" : ""/);
  assert.match(styles, /\.v2-app-shell \.content\s*\{[^}]*padding:\s*18px var\(--page-content-inline-spacing\) 32px/s);
  assert.match(styles, /\.v2-job-page > \.ui-page-header\s*\{\s*margin-bottom:\s*0;/s);
  assert.match(app, /<div className="sidebar-footer">[\s\S]*className="ui-page-header-folder sidebar-toggle"/);
  assert.match(app, /\{!isV2Route && <div className="sidebar-footer-info">/);
  assert.match(styles, /\.sidebar-navigation\s*\{[^}]*min-height:\s*0[^}]*overflow-x:\s*hidden[^}]*overflow-y:\s*auto[^}]*overscroll-behavior:\s*contain/s);
  assert.match(styles, /\.sidebar-footer\s*\{[^}]*flex:\s*0 0 auto/s);
  assert.match(styles, /\.v2-sidebar \.sidebar-footer\s*\{[^}]*justify-content:\s*flex-end[^}]*margin:\s*0 12px[^}]*padding:\s*8px 4px 12px/s);
  assert.doesNotMatch(scalePreference, /style\.setProperty\("zoom"/);
  assert.match(scalePreference, /style\.removeProperty\("zoom"\)/);
  assert.match(scalePreference, /--interface-font-size-increase/);
  assert.match(styles, /font-size:\s*calc\(13px \+ var\(--interface-font-size-increase\)\)/);
  assert.match(filesystemManager, /const localeRef = useRef\(props\.locale\);/);
  assert.match(filesystemManager, /\}, \[initialTopicId, props\.environment, pdfImport, requestedQuizId, dataset\]\);/);
  assert.doesNotMatch(filesystemManager, /\[[^\]]*(?:copy\.resultMissing|v3Unavailable)[^\]]*\]/);
  assert.doesNotMatch(styles, /\.sidebar-toggle[^}]*position:\s*absolute/s);
});

test("v2 configs uses the canonical compact configuration layout", () => {
  const app = readFileSync(new URL("../src/app/renderer/App.tsx", import.meta.url), "utf8");
  const sidebar = readFileSync(new URL("../src/app/renderer/SidebarNavigation.tsx", import.meta.url), "utf8");
  const page = readFileSync(new URL("../src/features/v2/pages/V2ConfigurationsPage.tsx", import.meta.url), "utf8");
  const shared = readFileSync(new URL("../src/shared/ui/ConfigurationList.tsx", import.meta.url), "utf8");
  assert.match(sidebar, /route: "\/v2\/configs"/);
  assert.match(app, /url\.pathname === "\/v2\/configurations"\) return `\/v2\/configs/);
  assert.match(page, /<ui\.ConfigurationSections sections=\{sections\}/);
  assert.doesNotMatch(page, /Active environment|firebaseEnvironment|SegmentedControl/);
  assert.match(page, /getFirebaseCliAccess/);
  assert.match(page, /openFirebaseCliLogin/);
  assert.match(page, /\["development", "staging", "production"\]/);
  assert.match(page, /applicationAccess/);
  assert.match(page, /AccountSignOutButton/);
  assert.doesNotMatch(page, /AccountMenu/);
  for (const status of ["ready", "not-set", "warning", "error"]) assert.match(shared, new RegExp(`\\b${status.replace("-", "\\-")}\\b`));
  assert.match(shared, /ui-configuration-item-icon-frame/);
  assert.match(shared, /ui-configuration-item-meta/);
  assert.match(shared, /ui-configuration-item-controls/);
  assert.match(shared, /<AccordionSection/);
  assert.match(shared, /expanded=\{!collapsed\.has\(section\.id\)\}/);
  assert.match(shared, /item\.status !== "ready"/);
  assert.match(shared, /ui-configuration-item-action/);
  assert.match(page, /configured \? copy\.updateConfiguration : copy\.openPrivateConfiguration/);
});

test("Firebase deployment access stays separate from application authentication", () => {
  const main = readFileSync(new URL("../src/features/deployment/main/firebase-cli-access.ts", import.meta.url), "utf8");
  const preload = readFileSync(new URL("../src/preload/preload.cts", import.meta.url), "utf8");
  assert.match(main, /firebase", "login:list", "--json"/);
  assert.match(main, /firebase", "projects:list", "--json"/);
  assert.match(main, /firebase login\$\{reauthenticate \? " --reauth" : ""\}/);
  assert.match(main, /GETGO_FIREBASE_\$\{environment\.toUpperCase\(\)\}_PROJECT_ID/);
  assert.match(preload, /firebase-cli:access/);
  assert.match(preload, /firebase-cli:login/);
});

test("v2 platform pages use flat action lists without nested panels", () => {
  const page = readFileSync(new URL("../src/features/v2/pages/V2WebDevelopmentPage.tsx", import.meta.url), "utf8");
  const local = page;
  const environment = readFileSync(new URL("../src/features/v2/pages/V2EnvironmentPage.tsx", import.meta.url), "utf8");
  const native = readFileSync(new URL("../src/features/v2/pages/V2NativePage.tsx", import.meta.url), "utf8");
  const shared = readFileSync(new URL("../src/features/v2/components/V2ActionList.tsx", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../src/renderer/styles.css", import.meta.url), "utf8");
  for (const source of [page, local, environment, native]) assert.match(source, /<V2ActionList>/);
  assert.match(shared, /className=\{`v2-action-row/);
  assert.match(shared, /className="v2-action-facts"/);
  assert.doesNotMatch(page, /SummaryStrip|PanelBody|v2-job-grid/);
  assert.doesNotMatch(local, /SummaryStrip|PanelBody/);
  assert.doesNotMatch(environment, /SummaryStrip|PanelBody className="v2-deploy-panel"/);
  assert.doesNotMatch(native, /v2-native-grid|PanelBody/);
  // Native pages lead with local testing, then a compact publish list; the Web page leads with local readiness.
  assert.match(native, /copy\.stageLocal[\s\S]*copy\.publishTitle[\s\S]*v2-compact-list/);
  assert.match(page, /copy\.stageLocal[\s\S]*copy\.deployWebTitle/);
  assert.match(styles, /\.v2-action-row \+ \.v2-action-row\s*\{[^}]*border-top/s);
  assert.match(styles, /\.v2-action-row\s*\{[^}]*align-items:\s*start;[^}]*padding:\s*16px 18px/s);
  assert.doesNotMatch(styles.match(/\.v2-action-row\s*\{[^}]*\}/s)?.[0] ?? "", /min-height/);
});

test("Firebase sign-in uses the shared modal and identifies its target project", () => {
  const dialog = readFileSync(new URL("../src/features/authentication/components/AuthDialog.tsx", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../src/renderer/styles.css", import.meta.url), "utf8");
  assert.match(dialog, /<DialogFrame presentation="modal"/);
  assert.match(dialog, /window\.getgo\.checkEnvironmentReadiness\(\)/);
  assert.match(dialog, /Sign in · \$\{environmentLabel\} Firebase/);
  assert.match(dialog, /target\?\.projectId/);
  assert.match(dialog, /<ProviderIcon provider="google"/);
  assert.match(dialog, /<ProviderIcon provider="apple"/);
  assert.match(styles, /\.auth-providers button > \.ui-button-icon\s*\{[^}]*position:\s*absolute;[^}]*left:\s*12px/s);
  assert.doesNotMatch(styles, /\.crud-dialog\.auth-dialog > header/);
});

test("v3 quiz review links distinguish static and dynamic tabs and keep old links", () => {
  const snapshot = {
    contests: [{ id: "maths" }],
    quizzes: [{ id: "quiz-1", key: "maths/quiz-1", contest: "maths", type: "contest" }],
    contentV2: { questions: [] },
  } as never;
  for (const tab of ["static", "review", "dynamic"] as const) {
    const route = "/topics/maths/quizzes/quiz-1?tab=" + tab + "&question=16";
    const result = restoredPage(snapshot, route, "topics", "v2", "v3");
    assert.equal(result.quizTab, tab === "dynamic" ? "dynamic" : "review");
    assert.equal(result.reviewQuestionNo, "16");
    assert.equal(result.standaloneReview, false);
  }
});

test("v3 competition quizzes expose review tabs without questions or source bundle tabs", () => {
  const overview = readFileSync(new URL("../src/features/topics/pages/quiz-manager/QuizOverviewPage.tsx", import.meta.url), "utf8");
  assert.match(overview, /\(!isV3 && quiz\.type === "contest"\) \|\| quiz\.type === "pronunciation"/);
  assert.match(overview, /id: "mismatches"/);
  assert.match(overview, /<QuizOriginMismatchTab/);
  assert.doesNotMatch(overview, /id: "source"/);
  assert.doesNotMatch(overview, /QuizSourceBundleTab/);
});

test("v3 folder headers omit legacy search, grade, and more controls", () => {
  const page = readFileSync(new URL("../src/features/topics/pages/quiz-manager/ManagerPage.tsx", import.meta.url), "utf8");
  assert.match(page, /\{!isV3 && \(!isContest \|\| contestTab === "quizzes"\) && <ManagerHeaderControls/);
});

test("v3 folder headers expose topic creation and PDF quiz import actions", () => {
  const source = readFileSync(new URL("../src/features/topics/pages/quiz-manager/ManagerPage.tsx", import.meta.url), "utf8");
  assert.match(source, /folderCopy\.createTopic/);
  assert.match(source, /folderCopy\.importQuiz/);
  assert.match(source, /setContestDialog\("create"\)/);
  assert.match(source, /setQuizDialog\("pdf-create"\)/);
  assert.match(source, /window\.getgo\.createContentV3Topic\(currentV3Path, topic\)/);
});

test("v3 folder headers use the shared folder action menu", () => {
  const source = readFileSync(new URL("../src/features/topics/pages/quiz-manager/ManagerPage.tsx", import.meta.url), "utf8");
  const manager = readFileSync(new URL("../src/features/topics/pages/QuizManager.tsx", import.meta.url), "utf8");
  assert.match(source, /<ActionMenu iconButton[\s\S]*label=\{folderCopy\.folderActions\}/);
  assert.match(source, /window\.getgo\.showContentV3Folder\(currentV3Path\)/);
  assert.match(source, /folderCopy\.moveToAnotherFolder/);
  assert.match(source, /disabled: !currentV3Path/);
  assert.match(source, /<V3TopicMoveDialog/);
  assert.match(source, /folderCopy\.editInfo[\s\S]*setFolderInfoDialogOpen\(true\)/);
  assert.match(source, /<V3FolderInfoDialog/);
  assert.match(source, /saveContentV3FolderInfo\(currentV3Path, input\)/);
  assert.match(manager, /renderManagerPage\(\{[\s\S]*moveTopicDialogOpen,[\s\S]*setMoveTopicDialogOpen,/);
});

test("v3 quiz pages expose the containing topic move workflow", () => {
  const overview = readFileSync(new URL("../src/features/topics/pages/quiz-manager/QuizOverviewPage.tsx", import.meta.url), "utf8");
  const managerPage = readFileSync(new URL("../src/features/topics/pages/quiz-manager/ManagerPage.tsx", import.meta.url), "utf8");
  const manager = readFileSync(new URL("../src/features/topics/pages/QuizManager.tsx", import.meta.url), "utf8");
  const quizPage = readFileSync(new URL("../src/features/topics/pages/quiz-manager/QuizPage.tsx", import.meta.url), "utf8");
  const dialog = readFileSync(new URL("../src/features/topics/components/V3TopicMoveDialog.tsx", import.meta.url), "utf8");
  const ipc = readFileSync(new URL("../src/features/topics/main/content-v2-crud-ipc.ts", import.meta.url), "utf8");
  const tree = readFileSync(new URL("../src/shared/ui/TreeView.tsx", import.meta.url), "utf8");
  assert.match(overview, /label=\{folderCopy\.folderActions\}/);
  assert.match(overview, /folderCopy\.openFolder/);
  assert.match(overview, /folderCopy\.moveToAnotherFolder/);
  assert.match(overview, /setMoveTopicDialogOpen\(true\)/);
  assert.match(overview, /listContentV3FolderChildren\(path\)/);
  assert.match(overview, /itemType="quiz"/);
  assert.match(overview, /folderCopy\.editInfo[\s\S]*setQuizDialog\(quiz\)/);
  assert.match(overview, /<QuizCrudDialog quiz=\{quiz\} contest=\{quizContest\}/);
  assert.match(overview, /managerApi\.updateQuiz\(quiz\.manifestPath, input\)/);
  assert.match(manager, /renderQuizPage\(\{[\s\S]*quizDialog,[\s\S]*setQuizDialog,/);
  assert.match(quizPage, /renderQuizOverview\(\{[\s\S]*quizDialog,[\s\S]*setQuizDialog,/);
  assert.match(overview, /window\.getgo\.moveContentV3Quiz\(currentPath, quiz\.id, destinationPath\)/);
  assert.doesNotMatch(overview, /window\.getgo\.moveContentV3Topic\(currentPath, destinationPath\)/);
  assert.match(overview, /destinationTopic[\s\S]*movedQuiz[\s\S]*setPage\(\{ kind: "quiz", quiz: movedQuiz \}\)/);
  assert.match(managerPage, /setPage\(\{ kind: "contest", contest: page\.contest \}\)/);
  assert.match(manager, /incoming\.page\.quiz\.manifestPath !== page\.quiz\.manifestPath[\s\S]*setPage\(incoming\.page\)/);
  assert.match(quizPage, /renderQuizOverview\(\{[\s\S]*moveTopicDialogOpen,[\s\S]*setMoveTopicDialogOpen,/);
  assert.match(dialog, /item\.path !== currentPath && !item\.path\.startsWith\(`\$\{currentPath\}\//);
  assert.match(ipc, /destinationParent\.startsWith\(`\$\{source\}\$\{path\.sep\}`\)/);
  assert.match(ipc, /contentV3FolderKind\(source\)/);
  assert.match(ipc, /contentV3FolderKind\(destinationParent\)/);
  assert.match(ipc, /await fs\.rename\(source, destination\)/);
  assert.match(dialog, /<ui\.TreeView[\s\S]*selectBranches/);
  assert.match(dialog, /<ui\.PageLoading label=\{copy\.loadingFolders\}/);
  assert.match(dialog, /defaultExpandedIds=\{\["__root__"\]\}/);
  assert.match(dialog, /onExpand=\{id => load/);
  assert.match(dialog, /leadingAction=\{<ui\.Button[\s\S]*copy\.newFolder/);
  assert.match(tree, /onExpand\?\.\(item\.id\)/);
  assert.doesNotMatch(dialog, /Search folders|searchFolders|<ui\.Input/);
  assert.doesNotMatch(dialog, /type: "select"/);
});

test("page loading fills its route container without adding viewport overflow", () => {
  const styles = readFileSync(new URL("../src/renderer/styles.css", import.meta.url), "utf8");
  const loadingRule = styles.match(/\.ui-page-loading\s*\{([\s\S]*?)\}/)?.[1] ?? "";
  assert.match(loadingRule, /height:\s*100%/);
  assert.match(loadingRule, /min-height:\s*0/);
  assert.doesNotMatch(loadingRule, /100vh|100dvh/);
  assert.match(styles, /\.page-transition:has\(> \.ui-page-loading\)\s*\{\s*display:\s*grid/);
});

test("dynamic question AI inputs do not take focus automatically", () => {
  const source = readFileSync(new URL("../src/features/quiz-editor/components/DynamicQuestionAi.tsx", import.meta.url), "utf8");
  assert.match(source, /<QuestionAiConversation[\s\S]*?autoFocus=\{false\}/);
  assert.doesNotMatch(source, /aria-label="AI instructions"\s+autoFocus=/);
});

test("explanation-only AI changes reject edits to other generator fields", () => {
  const source = readFileSync(new URL("../src/features/quiz-editor/components/DynamicQuestionAi.tsx", import.meta.url), "utf8");
  assert.match(source, /commandName === "\/update-explanation"/);
  assert.match(source, /field !== "explanationGeneratorTs"/);
  assert.match(source, /aiDynamicExplanationContentChanged/);
});
