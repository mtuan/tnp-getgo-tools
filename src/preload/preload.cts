import { contextBridge, ipcRenderer, webUtils } from "electron";
import type {
  AppSettings,
  DesktopApi,
  RepositoryViewData,
} from "../shared/domain/models.js";

const routeListeners = new Set<(route: string) => void>();
const pendingRoutes: string[] = [];
ipcRenderer.on("app:open-route", (_event, route: string) => {
  if (routeListeners.size === 0) pendingRoutes.push(route);
  else routeListeners.forEach((listener) => listener(route));
});

const api: DesktopApi = {
  listContentV3FolderChildren: (relativePath) => ipcRenderer.invoke("content-v3:folder:children", relativePath),
  loadContestCoverage: (relativePath) => ipcRenderer.invoke("content-v3:coverage", relativePath),
  readContestSchedule: () => ipcRenderer.invoke("contest-schedule:read"),
  checkContestSchedule: () => ipcRenderer.invoke("contest-schedule:check"),
  loadAllContestCoverage: () => ipcRenderer.invoke("content-v3:contests"),
  saveContestCoverageConfig: (relativePath, config) => ipcRenderer.invoke("content-v3:coverage:save", relativePath, config),
  readContestDuplicates: () => ipcRenderer.invoke("content-v3:contest-duplicates"),
  saveContestDuplicate: (contest, item, keep) => ipcRenderer.invoke("content-v3:contest-duplicate:save", contest, item, keep),
  saveContestQuizRegion: (manifestPath, region) => ipcRenderer.invoke("content-v3:quiz-region:save", manifestPath, region),
  saveContestDistinct: (contest, a, b, distinct) => ipcRenderer.invoke("content-v3:contest-distinct:save", contest, a, b, distinct),
  placeContestSourceFile: (relativePath, sourcePath, slot, pages) => ipcRenderer.invoke("content-v3:coverage:place-source", relativePath, sourcePath, slot, pages),
  createContentV3Folder: (parentPath, name) => ipcRenderer.invoke("content-v3:folder:create", parentPath, name),
  createContentV3Topic: (parentPath, topic) => ipcRenderer.invoke("content-v3:topic:create", parentPath, topic),
  saveContentV3FolderInfo: (relativePath, info) => ipcRenderer.invoke("content-v3:folder-info:save", relativePath, info),
  getContentV3FolderMetadata: (relativePath) => ipcRenderer.invoke("content-v3:folder-info:get", relativePath),
  moveContentV3Topic: (topicPath, destinationPath) => ipcRenderer.invoke("content-v3:topic:move", topicPath, destinationPath),
  trashContentV3Topic: (topicPath) => ipcRenderer.invoke("content-v3:topic:trash", topicPath),
  moveContentV3Quiz: (topicPath, quizId, destinationPath) => ipcRenderer.invoke("content-v3:quiz:move", topicPath, quizId, destinationPath),
  showContentV3Folder: (relativePath) => ipcRenderer.invoke("content-v3:folder:show", relativePath),
  previewContentV3FolderMigration: () => ipcRenderer.invoke("content-v3:folders:migration:preview"),
  migrateContentV3FolderStructure: () => ipcRenderer.invoke("content-v3:folders:migration:run"),
  discoverAmcArchive: () => ipcRenderer.invoke("amc-import:archive:discover"),
  previewAmcPaper: (contest, year) => ipcRenderer.invoke("amc-import:paper:preview", contest, year),
  importAmcPaper: (preview, overwrite) => ipcRenderer.invoke("amc-import:paper:import", preview, overwrite),
  loadAmcImportDashboard: (refreshArchive) => ipcRenderer.invoke("amc-import:dashboard:load", refreshArchive),
  startAmcImport: (input) => ipcRenderer.invoke("amc-import:run", input),
  onOpenRoute: (listener) => {
    routeListeners.add(listener);
    pendingRoutes.splice(0).forEach((route) => listener(route));
    return () => routeListeners.delete(listener);
  },
  listDesignProjects: () => ipcRenderer.invoke("designs:projects:list"),
  createDesignProject: (input) => ipcRenderer.invoke("designs:projects:create", input),
  updateDesignProject: (id, input) => ipcRenderer.invoke("designs:projects:update", id, input),
  loadDesignProject: (id) => ipcRenderer.invoke("designs:projects:load", id),
  generateDesignPage: (id, input) => ipcRenderer.invoke("designs:pages:generate", id, input),
  deleteDesignPage: (id, pageId) => ipcRenderer.invoke("designs:pages:delete", id, pageId),
  showDesignProjectFolder: (id) => ipcRenderer.invoke("designs:projects:show", id),
  getDesignPreviewUrl: (id, pageId, viewport, theme) => ipcRenderer.invoke("designs:preview:url", id, pageId, viewport, theme),
  getDesignReferenceUrl: (id, pageId, viewport, theme) => ipcRenderer.invoke("designs:reference:url", id, pageId, viewport, theme),
  listScreenshotProjects: () => ipcRenderer.invoke("screenshots:projects:list"),
  createScreenshotProject: (input) => ipcRenderer.invoke("screenshots:projects:create", input),
  updateScreenshotProject: (projectId, input) => ipcRenderer.invoke("screenshots:projects:update", projectId, input),
  loadScreenshotProject: (projectId) => ipcRenderer.invoke("screenshots:projects:load", projectId),
  loadScreenshotProjectAnalysis: (projectId) => ipcRenderer.invoke("screenshots:analysis:load", projectId),
  inspectClipboardScreenshot: () => ipcRenderer.invoke("screenshots:clipboard:inspect"),
  addScreenshot: (projectId, imageDataUrl, metadata, domSnapshot) => ipcRenderer.invoke("screenshots:add", projectId, imageDataUrl, metadata, domSnapshot),
  updateScreenshot: (projectId, screenshotId, metadata) => ipcRenderer.invoke("screenshots:update", projectId, screenshotId, metadata),
  deleteScreenshot: (projectId, screenshotId) => ipcRenderer.invoke("screenshots:delete", projectId, screenshotId),
  deleteScreenshotPage: (projectId, route) => ipcRenderer.invoke("screenshots:page:delete", projectId, route),
  clearScreenshotPage: (projectId, route) => ipcRenderer.invoke("screenshots:page:clear", projectId, route),
  clearScreenshots: (projectId) => ipcRenderer.invoke("screenshots:clear", projectId),
  clearScreenshotProjectData: (projectId) => ipcRenderer.invoke("screenshots:clear-all-data", projectId),
  clearPreviewBrowserData: () => ipcRenderer.invoke("screenshots:preview:clear-data") as Promise<void>,
  showScreenshotProjectFolder: (projectId) => ipcRenderer.invoke("screenshots:projects:show", projectId) as Promise<void>,
  updatePageBreakdown: (projectId, input) => ipcRenderer.invoke("screenshots:breakdown:update", projectId, input),
  restartApp: () => ipcRenderer.invoke("app:restart") as Promise<void>,
  getAppearance: () => ipcRenderer.invoke("appearance:get"),
  setAppearance: (source) => ipcRenderer.invoke("appearance:set", source),
  checkStartupEnvironment: (mockIssues) => ipcRenderer.invoke("startup-environment:check", mockIssues),
  openEnvironmentConfiguration: () => ipcRenderer.invoke("startup-environment:open-configuration") as Promise<void>,
  resolveStartupRepository: (checkId, preview) => ipcRenderer.invoke("startup-environment:resolve-repository", checkId, preview),
  saveStartupSecret: (checkId, value) => ipcRenderer.invoke("startup-environment:save-secret", checkId, value),
  installStartupDependency: (checkId) => ipcRenderer.invoke("startup-environment:install", checkId),
  browseImagePdfInputs: (mode) => ipcRenderer.invoke("utility:pdf:browse", mode),
  loadImagePdfInputs: (paths) => ipcRenderer.invoke("utility:pdf:load-inputs", paths),
  detectImagePdfOrientations: (paths) => ipcRenderer.invoke("utility:pdf:detect-orientations", paths),
  resolveDroppedFilePath: (file) => webUtils.getPathForFile(file),
  saveGeneratedPdf: (data, suggestedName, defaultDirectory) => ipcRenderer.invoke("utility:pdf:save", data, suggestedName, defaultDirectory),
  getSettings: () => ipcRenderer.invoke("settings:get") as Promise<AppSettings>,
  chooseRepository: () => ipcRenderer.invoke("repository:choose") as Promise<string | null>,
  loadLegacyOverview: (path?: string) =>
    ipcRenderer.invoke("legacy:overview:load", path) as Promise<RepositoryViewData>,
  publishMarketplaceTopic: (topicId, state) =>
    ipcRenderer.invoke("marketplace:topics:publish", topicId, state),
  syncMarketplaceTopicReviews: (topicId) =>
    ipcRenderer.invoke("marketplace:topic-reviews:sync", topicId),
  syncListedMarketplaceTopicReviews: () =>
    ipcRenderer.invoke("marketplace:listed-topic-reviews:sync"),
  listMarketplaceTopicReviews: (input) =>
    ipcRenderer.invoke("marketplace:topic-reviews:list", input),
  clearMarketplaceTopicReviews: (topicId) =>
    ipcRenderer.invoke("marketplace:topic-reviews:clear", topicId),
  syncContentV2Marketplace: (items) =>
    ipcRenderer.invoke("marketplace:topics:sync-all", items),
  listPaymentPackages: () => ipcRenderer.invoke("payment-packages:list"),
  savePaymentPackages: (items) => ipcRenderer.invoke("payment-packages:save", items),
  syncPaymentPackages: (target) => ipcRenderer.invoke("payment-packages:sync", target),
  getVietQrRuntimeStatus: (target) => ipcRenderer.invoke("vietqr-runtime:status", target),
  configureVietQrRuntime: (input, target) => ipcRenderer.invoke("vietqr-runtime:configure", input, target),
  disableVietQrRuntime: (target) => ipcRenderer.invoke("vietqr-runtime:disable", target),
  loadGetGoAccessPolicy: (target) => ipcRenderer.invoke("getgo-access-policy:load", target),
  saveGetGoAccessPolicy: (policy, target) => ipcRenderer.invoke("getgo-access-policy:save", policy, target),
  listPaymentEvents: () => ipcRenderer.invoke("payment-events:list"),
  savePaymentEvents: (items) => ipcRenderer.invoke("payment-events:save", items),
  syncPaymentEvents: (target) => ipcRenderer.invoke("payment-events:sync", target),
  getConfigDeployState: (target) => ipcRenderer.invoke("config-deploy:state", target),
  listBillingOrders: (query, target) => ipcRenderer.invoke("billing-orders:list", query, target),
  loadBillingOrderDetail: (orderId, target) => ipcRenderer.invoke("billing-orders:detail", orderId, target),
  listPaymentReviews: (cursor, limit, target) => ipcRenderer.invoke("payment-reviews:list", { cursor, limit }, target),
  resolvePaymentReview: (reviewId, feedback, target) => ipcRenderer.invoke("payment-reviews:resolve", { reviewId, feedback }, target),
  listGetGoMembers: (query) => ipcRenderer.invoke("members:list", query),
  setGetGoMembership: (memberId, membership, startsAt, expiresAt) => ipcRenderer.invoke("members:set-membership", memberId, membership, startsAt, expiresAt),
  deleteGetGoMember: (memberId) => ipcRenderer.invoke("members:delete", memberId),
  suggestGetGoUpgradeTestEmail: () => ipcRenderer.invoke("members:upgrade-test-account", { action: "suggest" }),
  createGetGoUpgradeTestAccount: (email, password, scenario) => ipcRenderer.invoke("members:upgrade-test-account", { action: "create", email, password, scenario }),
  loadSafeWordDictionary: () => ipcRenderer.invoke("content-safety:dictionary:load"),
  saveSafeWordDictionary: (dictionary) => ipcRenderer.invoke("content-safety:dictionary:save", dictionary),
  getSafeWordSyncStatus: () => ipcRenderer.invoke("content-safety:dictionary:sync-status"),
  syncSafeWordDictionary: () => ipcRenderer.invoke("content-safety:dictionary:sync"),
  inspectContentSafety: (value) => ipcRenderer.invoke("content-safety:inspect", value),
  chooseAvatarSetsFolder: () => ipcRenderer.invoke("avatar-sets:choose"),
  loadAvatarSets: (sourcePath) => ipcRenderer.invoke("avatar-sets:load", sourcePath),
  getContentV3DeployState: (target) => ipcRenderer.invoke("content-v3-deploy:state", target),
  verifyContentV3Deploy: (target) => ipcRenderer.invoke("content-v3-deploy:verify", target),
  deployContentV3: (target, scope) => ipcRenderer.invoke("content-v3-deploy:deploy", target, scope),
  setContentV3Hidden: (target, items, hidden) => ipcRenderer.invoke("content-v3-deploy:hidden", target, items, hidden),
  previewContentV3Quiz: (target, quizId) => ipcRenderer.invoke("content-v3-deploy:preview", target, quizId),
  getV2FormatDeployState: (target) => ipcRenderer.invoke("content-v2-format:state", target),
  deployV2Format: (target, scope) => ipcRenderer.invoke("content-v2-format:deploy", target, scope),
  verifyV2Format: (target) => ipcRenderer.invoke("content-v2-format:verify", target),
  getLocalMarket: () => ipcRenderer.invoke("market-preview:local"),
  previewLocalMarketQuiz: (quizId) => ipcRenderer.invoke("market-preview:local-quiz", quizId),
  getMarketCatalog: (target) => ipcRenderer.invoke("market-preview:catalog", target),
  getMarketQuizzes: (target, topicId, topicAccess) => ipcRenderer.invoke("market-preview:quizzes", target, topicId, topicAccess),
  previewMarketQuiz: (target, topicId, quizId) => ipcRenderer.invoke("market-preview:quiz", target, topicId, quizId),
  previewV2FormatQuiz: (target, quizId) => ipcRenderer.invoke("content-v2-format:preview", target, quizId),
  syncAvatarSets: (sourcePath) => ipcRenderer.invoke("avatar-sets:sync", sourcePath),
  onContentSafetyWarning: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, warning: Parameters<typeof listener>[0]) => listener(warning);
    ipcRenderer.on("content-safety:warning", handler);
    return () => ipcRenderer.removeListener("content-safety:warning", handler);
  },
  loadContentV2Topic: (topicId, dataset) =>
    ipcRenderer.invoke("content-v2:topic:load", topicId, dataset),
  loadContentV2Route: (topicId, dataset, quizId, groupPath) =>
    ipcRenderer.invoke("content-v2:route:load", topicId, dataset, quizId, groupPath),
  loadContentV2SyncPreview: () =>
    ipcRenderer.invoke("content-v2:sync-preview:load"),
  loadContentV2Quiz: (topicId, quizId, dataset) =>
    ipcRenderer.invoke("content-v2:quiz:load", topicId, quizId, dataset),
  openQuizSourcePdf: (manifestPath) =>
    ipcRenderer.invoke("content-v2:quiz:source-pdf:open", manifestPath) as Promise<void>,
  readQuizSourcePdf: (manifestPath) =>
    ipcRenderer.invoke("content-v2:quiz:source-pdf:read", manifestPath) as Promise<Uint8Array>,
  loadQuizSourceBundle: (manifestPath) =>
    ipcRenderer.invoke("content-v2:quiz:source-bundle:load", manifestPath),
  ensureQuizSourceBundleTopic: (manifestPath, sectionId) =>
    ipcRenderer.invoke("content-v2:quiz:source-bundle:ensure-topic", manifestPath, sectionId),
  planQuizExamSplit: (manifestPath) =>
    ipcRenderer.invoke("content-v2:quiz:exam-split:plan", manifestPath),
  splitQuizByExam: (manifestPath) =>
    ipcRenderer.invoke("content-v2:quiz:exam-split:run", manifestPath),
  ensureQuizSourceExtraction: (manifestPath) =>
    ipcRenderer.invoke("content-v2:quiz:source-extract:ensure", manifestPath),
  listQuizPickerAssets: (manifestPath) => ipcRenderer.invoke("content-v2:quiz:picker-assets", manifestPath),
  getQuizImageSourceSize: (manifestPath, reference) => ipcRenderer.invoke("content-v2:quiz:image-source-size", manifestPath, reference),
  copyQuizPickerAsset: (source, destination, reference) => ipcRenderer.invoke("content-v2:quiz:picker-asset:copy", source, destination, reference),
  readQuizSourceExtractImage: (manifestPath, asset) =>
    ipcRenderer.invoke("content-v2:quiz:source-extract:image:read", manifestPath, asset) as Promise<string>,
  replaceQuizAssetFromSourceExtract: (manifestPath, targetReference, asset, sourceManifestPath) =>
    ipcRenderer.invoke("content-v2:quiz:source-extract:image:replace", manifestPath, targetReference, asset, sourceManifestPath),
  addQuizAssetFromSourceExtract: (manifestPath, asset, sourceManifestPath) =>
    ipcRenderer.invoke("content-v2:quiz:source-extract:image:add", manifestPath, asset, sourceManifestPath),
  openContentSource: (src, ownerPath) =>
    ipcRenderer.invoke("content-v2:source:open", src, ownerPath) as Promise<void>,
  loadContentV2Question: (topicId, quizId, questionId, dataset) =>
    ipcRenderer.invoke("content-v2:question:load", topicId, quizId, questionId, dataset),
  syncQuestionFeedback: () => ipcRenderer.invoke("question-feedback:sync"),
  listAllQuestionFeedback: () => ipcRenderer.invoke("question-feedback:list-all"),
  listQuestionFeedbackOverview: () => ipcRenderer.invoke("question-feedback:overview"),
  loadQuestionFeedback: (topicId, quizId, questionId) =>
    ipcRenderer.invoke("question-feedback:list", topicId, quizId, questionId),
  updateQuestionFeedbackReview: (topicId, quizId, feedbackId, status, note) =>
    ipcRenderer.invoke("question-feedback:review", topicId, quizId, feedbackId, status, note),
  loadContentV2QuizResources: (topicId, quizId) =>
    ipcRenderer.invoke("content-v2:quiz:resources", topicId, quizId),
  saveContentV2QuizDictionary: (topicId, quizId, dictionary) =>
    ipcRenderer.invoke("content-v2:quiz:dictionary:save", topicId, quizId, dictionary),
  loadContentV2TopicDictionary: (topicId) =>
    ipcRenderer.invoke("content-v2:topic:dictionary:load", topicId),
  saveContentV2TopicDictionary: (topicId, dictionary) =>
    ipcRenderer.invoke("content-v2:topic:dictionary:save", topicId, dictionary),
  listContentV2TopicAssets: (topicId) =>
    ipcRenderer.invoke("content-v2:topic:assets:list", topicId),
  readContentV2TopicAsset: (topicId, filename) =>
    ipcRenderer.invoke("content-v2:topic:asset:read", topicId, filename),
  importContentV2TopicAssets: (topicId) =>
    ipcRenderer.invoke("content-v2:topic:assets:import", topicId),
  trashContentV2TopicAsset: (topicId, filename) =>
    ipcRenderer.invoke("content-v2:topic:asset:trash", topicId, filename),
  showContentV2TopicAssetsFolder: (topicId) =>
    ipcRenderer.invoke("content-v2:topic:assets:show", topicId),
  saveContentV2Topic: (topic, dataset) =>
    ipcRenderer.invoke("content-v2:topic:save", topic, dataset),
  setContentV2MarketplaceState: (target, ids, state, topicId) =>
    ipcRenderer.invoke("content-v2:marketplace-state:set", target, ids, state, topicId),
  applyContentV2MarketplaceAccess: () =>
    ipcRenderer.invoke("content-v2:marketplace-access:apply"),
  saveContentV2Quiz: (topicId, quiz, dataset) =>
    ipcRenderer.invoke("content-v2:quiz:save", topicId, quiz, dataset),
  saveContentV2Question: (topicId, quizId, question, dataset) =>
    ipcRenderer.invoke("content-v2:question:save", topicId, quizId, question, dataset),
  createContentV2ContextQuestion: (topicId, quizId, beforeQuestionId, dataset) =>
    ipcRenderer.invoke("content-v2:context-question:create", topicId, quizId, beforeQuestionId, dataset),
  saveContentV3QuizNormalization: (topicId, quizId, changes) =>
    ipcRenderer.invoke("content-v3:questions:save-normalization", topicId, quizId, changes),
  previewContentV2QuizPublish: (topicId, quizId) =>
    ipcRenderer.invoke("content-v2:quiz:publish-preview", topicId, quizId),
  previewContentV2TopicPublish: (topicId) =>
    ipcRenderer.invoke("content-v2:topic:publish-preview", topicId),
  markAllContentV2QuizQuestionsReviewed: (topicId, quizId) =>
    ipcRenderer.invoke("content-v2:questions:review-all", topicId, quizId),
  deleteContentV2Topic: (topicId) =>
    ipcRenderer.invoke("content-v2:topic:delete", topicId),
  deleteContentV2Quiz: (topicId, quizId, dataset) =>
    ipcRenderer.invoke("content-v2:quiz:delete", topicId, quizId, dataset),
  deleteContentV2Question: (topicId, quizId, questionId) =>
    ipcRenderer.invoke(
      "content-v2:question:delete",
      topicId,
      quizId,
      questionId,
    ),
  setEnvironment: (environment) =>
    ipcRenderer.invoke(
      "settings:environment",
      environment,
    ) as Promise<AppSettings>,
  setAiProfile: (profile) =>
    ipcRenderer.invoke("settings:ai-profile", profile) as Promise<AppSettings>,
  setAiCliProvider: (provider) =>
    ipcRenderer.invoke("settings:ai-cli-provider", provider) as Promise<AppSettings>,
  signInAiProvider: (provider) =>
    ipcRenderer.invoke("ai:provider-sign-in", provider) as Promise<void>,
  getAiProviderStatuses: () => ipcRenderer.invoke("ai:provider-status"),
  setLocale: (locale) =>
    ipcRenderer.invoke("settings:locale", locale) as Promise<AppSettings>,
  setSpeechSettings: (language, settings) =>
    ipcRenderer.invoke(
      "settings:speech",
      language,
      settings,
    ) as Promise<AppSettings>,
  checkEnvironmentReadiness: () => ipcRenderer.invoke("environment:readiness"),
  getFirebaseCliAccess: () => ipcRenderer.invoke("firebase-cli:access"),
  openFirebaseCliLogin: (reauthenticate) => ipcRenderer.invoke("firebase-cli:login", reauthenticate),
  publishQuiz: (contestId, quizId) =>
    ipcRenderer.invoke("publishing:quiz", contestId, quizId),
  publishContentV2Topic: (topicId) =>
    ipcRenderer.invoke("content-v2:topic:publish", topicId),
  publishContentV2Quiz: (topicId, quizId, force) =>
    ipcRenderer.invoke("content-v2:quiz:publish", topicId, quizId, force),
  showInFolder: (path) =>
    ipcRenderer.invoke("shell:show", path) as Promise<void>,
  showQuizQuestionInFolder: (manifestPath, questionNo) =>
    ipcRenderer.invoke(
      "shell:show-question",
      manifestPath,
      questionNo,
    ) as Promise<void>,
  readQuizAsset: (manifestPath, assetReference) =>
    ipcRenderer.invoke(
      "quiz-asset:read",
      manifestPath,
      assetReference,
    ) as Promise<string>,
  saveQuizAsset: (manifestPath, suggestedName, dataUrl) =>
    ipcRenderer.invoke(
      "quiz-asset:save",
      manifestPath,
      suggestedName,
      dataUrl,
    ) as Promise<{ reference: string; preview: string }>,
  readQuizSource: (manifestPath) =>
    ipcRenderer.invoke("quiz-source:read", manifestPath) as Promise<string>,
  saveQuizSource: (manifestPath, source) =>
    ipcRenderer.invoke(
      "quiz-source:save",
      manifestPath,
      source,
    ) as Promise<void>,
  readSavedQuizQuestions: (manifestPath) => ipcRenderer.invoke("content-v3:quiz-questions:read", manifestPath),
  loadQuizQuestions: (manifestPath) =>
    ipcRenderer.invoke("quiz-questions:load", manifestPath),
  loadAlphabetDictionary: (manifestPath) =>
    ipcRenderer.invoke("alphabet-dictionary:load", manifestPath),
  saveAlphabetDictionary: (manifestPath, dictionary) =>
    ipcRenderer.invoke("alphabet-dictionary:save", manifestPath, dictionary),
  migrateLegacyQuizzes: (contestId) =>
    ipcRenderer.invoke("quiz-questions:migrate-legacy", contestId),
  saveQuizQuestion: (manifestPath, question) =>
    ipcRenderer.invoke("quiz-questions:save", manifestPath, question),
  markAllQuizQuestionsReviewed: (manifestPath) =>
    ipcRenderer.invoke("quiz-questions:review-all", manifestPath),
  createQuizQuestion: (manifestPath) =>
    ipcRenderer.invoke("quiz-questions:create", manifestPath),
  reorderQuizQuestions: (manifestPath, questionNumbers) =>
    ipcRenderer.invoke("quiz-questions:reorder", manifestPath, questionNumbers),
  deleteQuizQuestion: (manifestPath, questionNo) =>
    ipcRenderer.invoke("quiz-questions:delete", manifestPath, questionNo),
  resetQuizQuestion: (manifestPath, question) =>
    ipcRenderer.invoke("quiz-questions:reset", manifestPath, question),
  openExternal: (url) =>
    ipcRenderer.invoke("shell:open-external", url) as Promise<void>,
  copyText: (text) =>
    ipcRenderer.invoke("clipboard:write", text) as Promise<void>,
  resolveYouTubeResources: (urls) =>
    ipcRenderer.invoke("resources:youtube:resolve", urls),
  createContest: (settings) =>
    ipcRenderer.invoke(
      "crud:contest:create",
      settings,
    ) as Promise<RepositoryViewData>,
  updateContest: (id, settings) =>
    ipcRenderer.invoke(
      "crud:contest:update",
      id,
      settings,
    ) as Promise<RepositoryViewData>,
  renameContest: (currentId, nextId) =>
    ipcRenderer.invoke(
      "crud:contest:rename",
      currentId,
      nextId,
    ) as Promise<RepositoryViewData>,
  deleteContest: (id) =>
    ipcRenderer.invoke(
      "crud:contest:delete",
      id,
    ) as Promise<RepositoryViewData>,
  createQuiz: (contest, input) =>
    ipcRenderer.invoke(
      "crud:quiz:create",
      contest,
      input,
    ) as Promise<RepositoryViewData>,
  updateQuiz: (manifestPath, input) =>
    ipcRenderer.invoke(
      "crud:quiz:update",
      manifestPath,
      input,
    ) as Promise<RepositoryViewData>,
  deleteQuiz: (manifestPath) =>
    ipcRenderer.invoke(
      "crud:quiz:delete",
      manifestPath,
    ) as Promise<RepositoryViewData>,
  getAuthState: (environment) => ipcRenderer.invoke("auth:state", environment),
  signIn: (email, password, environment) =>
    ipcRenderer.invoke("auth:sign-in", email, password, environment),
  signInWithProvider: (provider, environment) =>
    ipcRenderer.invoke("auth:provider", provider, environment),
  signOut: () => ipcRenderer.invoke("auth:sign-out"),
  changePassword: (password) =>
    ipcRenderer.invoke("auth:change-password", password),
  createDynamicQuestionProposal: (input) =>
    ipcRenderer.invoke("ai:dynamic-question", input),
  createDynamicQuestionProposalWithCodex: (input) =>
    ipcRenderer.invoke("ai:dynamic-question:codex", input),
  fixDynamicQuestion: (input) =>
    ipcRenderer.invoke("ai:fix-dynamic-question", input),
  cancelDynamicQuestionAi: () =>
    ipcRenderer.invoke("ai:cancel-dynamic-question"),
  startAiMigrationJob: (input) =>
    ipcRenderer.invoke("ai-migration:start", input),
  startTopicAiMigrationJob: (input) =>
    ipcRenderer.invoke("ai-migration:topic:start", input),
  startAllTopicsAiMigrationJob: (input) =>
    ipcRenderer.invoke("ai-migration:topics:start", input),
  startAnswerVerificationJob: (input) =>
    ipcRenderer.invoke("ai-migration:verify-answers:start", input),
  startDynamicConversionJob: (input) =>
    ipcRenderer.invoke("ai-migration:convert-dynamic:start", input),
  startDetectContextsJob: (input) =>
    ipcRenderer.invoke("ai-migration:detect-contexts:start", input),
  startConvertLatexJob: (input) =>
    ipcRenderer.invoke("ai-migration:convert-latex:start", input),
  startFixSymbolsJob: (input) =>
    ipcRenderer.invoke("ai-migration:fix-symbols:start", input),
  startTranslateChoicesJob: (input) =>
    ipcRenderer.invoke("ai-migration:translate-choices:start", input),
  startAnswerCheckJob: (input) =>
    ipcRenderer.invoke("ai-migration:check-answers:start", input),
  loadQuizAnswerChecks: (input) => ipcRenderer.invoke("answer-checks:load", input),
  applyAnswerVersion: (input) => ipcRenderer.invoke("answer-checks:apply", input),
  getAiMigrationJobs: () => ipcRenderer.invoke("ai-migration:list"),
  startDynamicQuestionAiJob: (input) => ipcRenderer.invoke("ai:question-job:start", input),
  chooseQuizSourcePdf: (locale) => ipcRenderer.invoke("ai:pdf-quiz:choose-source", locale),
  onDynamicValidation: (handler: (input: import("../shared/domain/models.js").DynamicValidationInput) =>
    Promise<import("../shared/domain/models.js").DynamicValidationResult>) => {
    ipcRenderer.on("ai:validate-dynamic-preview", (_event, id, input) => {
      void Promise.resolve().then(() => handler(input)).then(
        result => ipcRenderer.send("ai:dynamic-preview-validation-result", id, result),
        error => ipcRenderer.send("ai:dynamic-preview-validation-result", id, null, String(error)),
      );
    });
  },
  getDynamicQuestionAiJobs: () => ipcRenderer.invoke("ai:question-job:list"),
  getDynamicQuestionAiJob: (jobId) => ipcRenderer.invoke("ai:question-job:get", jobId),
  resolveDynamicQuestionAiJobDraft: (jobId, resolution) =>
    ipcRenderer.invoke("ai:question-job:resolve-draft", jobId, resolution),
  getBackgroundJobs: () => ipcRenderer.invoke("jobs:list"),
  getJobSourceRoute: (id) => ipcRenderer.invoke("jobs:source-route", id),
  reportRoute: (route) => ipcRenderer.send("app:route", route),
  startDeployment: (operation, component, target, product) =>
    ipcRenderer.invoke("deployment:start", operation, component, target, product),
  getDeploymentState: (target) => ipcRenderer.invoke("deployment:state", target),
  runReleaseDoctor: (target) => ipcRenderer.invoke("release:doctor", target),
  startRelease: (target, scope) => ipcRenderer.invoke("release:start", target, scope),
  listWebReleases: () => ipcRenderer.invoke("release:web:list"),
  getWebBuildReadiness: () => ipcRenderer.invoke("release:web:build-readiness"),
  startWebBuild: (note) => ipcRenderer.invoke("release:web:build", note),
  clearFailedWebBuilds: () => ipcRenderer.invoke("release:web:clear-failed-builds"),
  getWebReleaseReadiness: (target, releaseId) => ipcRenderer.invoke("release:web:readiness", target, releaseId),
  configureAppleIapSecret: (target) => ipcRenderer.invoke("release:web:configure-apple-iap", target),
  configureGooglePlayIapSecret: (target) => ipcRenderer.invoke("release:web:configure-google-play-iap", target),
  activateWebRelease: (target, releaseId, bypassChecklist) => ipcRenderer.invoke("release:web:activate", target, releaseId, bypassChecklist),
  promoteWebRelease: (releaseId) => ipcRenderer.invoke("release:web:promote", releaseId),
  deleteWebRelease: (releaseId) => ipcRenderer.invoke("release:web:delete", releaseId),
  rollbackWebRelease: (target, releaseId) => ipcRenderer.invoke("release:web:rollback", target, releaseId),
  updateNativeVersion: (increment) => ipcRenderer.invoke("native-version:update", increment),
  openNativeProject: (platform, target, product) => ipcRenderer.invoke("native-project:open", platform, target, product),
  getLocalWebRuntime: (product) => ipcRenderer.invoke("local-web:state", product),
  startLocalWebRuntime: (product, target, protocol) => ipcRenderer.invoke("local-web:start", product, target, protocol),
  restartLocalWebRuntime: (product, target, protocol) => ipcRenderer.invoke("local-web:restart", product, target, protocol),
  stopLocalWebRuntime: (product) => ipcRenderer.invoke("local-web:stop", product),
  getWebGitStatus: () => ipcRenderer.invoke("web-git:status"),
  getWebGitSummary: () => ipcRenderer.invoke("web-git:summary"),
  startWebGitJob: (request) => ipcRenderer.invoke("web-git:start-job", request),
  cancelBackgroundJob: (jobId) => ipcRenderer.invoke("jobs:cancel", jobId),
  pauseBackgroundJob: (jobId) => ipcRenderer.invoke("jobs:pause", jobId),
  resumeBackgroundJob: (jobId) => ipcRenderer.invoke("jobs:resume", jobId),
  retryBackgroundJobTask: (jobId, taskId) => ipcRenderer.invoke("jobs:retry-task", jobId, taskId),
  retryBackgroundJob: (jobId) => ipcRenderer.invoke("jobs:retry", jobId),
  openBackgroundJobTaskFile: (jobId, taskId) => ipcRenderer.invoke("jobs:open-task-file", jobId, taskId),
  deleteBackgroundJob: (jobId) => ipcRenderer.invoke("jobs:delete", jobId),
  clearFinishedBackgroundJobs: () => ipcRenderer.invoke("jobs:clear-finished"),
  startSourcePdfSync: () => ipcRenderer.invoke("jobs:source-pdf-sync:start"),
  startArchiveV3Import: (request: unknown) => ipcRenderer.invoke("jobs:archive-v3-import:start", request),
  listSourcePdfFolder: (folder: string) => ipcRenderer.invoke("source-pdfs:list", folder),
  listArchiveImportPapers: () => ipcRenderer.invoke("source-pdfs:import-papers"),
  openSourcePdf: (file: string) => ipcRenderer.invoke("source-pdfs:open", file) as Promise<void>,
  readSourcePdf: (file: string) => ipcRenderer.invoke("source-pdfs:read", file) as Promise<Uint8Array>,
  listSourceSites: () => ipcRenderer.invoke("source-sites:list"),
  getSourceSite: (id: string) => ipcRenderer.invoke("source-sites:get", id),
  listAllSourceSiteFiles: () => ipcRenderer.invoke("source-sites:all-files"),
  createSourceSite: (input: unknown) => ipcRenderer.invoke("source-sites:create", input),
  updateSourceSite: (id: string, input: unknown) => ipcRenderer.invoke("source-sites:update", id, input),
  deleteSourceSite: (id: string) => ipcRenderer.invoke("source-sites:delete", id),
  rescanSourceSites: (ids: string[]) => ipcRenderer.invoke("source-sites:rescan", ids) as Promise<void>,
  downloadSourceSiteFiles: (id: string, urls: string[]) => ipcRenderer.invoke("source-sites:download", id, urls) as Promise<void>,
  readSourceSitePdfs: (ids?: string[], contest?: string) => ipcRenderer.invoke("source-sites:read-pdfs", ids ?? [], contest) as Promise<void>,
  saveSourceFileFacts: (key: string, facts: unknown) => ipcRenderer.invoke("source-sites:file-facts:save", key, facts),
  addSourceFileValue: (fact, contest, value) => ipcRenderer.invoke("source-sites:vocabulary:add", fact, contest, value),
  openSourceSiteUrl: (url: string) => ipcRenderer.invoke("source-sites:open-url", url) as Promise<void>,
  setAiMigrationConcurrency: (concurrency) =>
    ipcRenderer.invoke("ai-migration:concurrency", concurrency),
  cancelAiMigrationJob: (jobId) =>
    ipcRenderer.invoke("ai-migration:cancel", jobId),
};

contextBridge.exposeInMainWorld("getgo", api);
