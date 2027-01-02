import { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell } from "electron";
import { config as loadEnvironment } from "dotenv";
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadLegacyOverviewFromFiles } from "../../features/topics/repository/quiz-repository.js";
import { loadQuizQuestions } from "../../features/quiz-editor/repository/quiz-questions.js";
import { createPublishPayloadFromQuestions, recordPublishedHash } from "../../features/topics/repository/quiz-publishing.js";
import { SettingsStore } from "../../features/settings/main/settings.js";
import { StartupEnvironmentService } from "../../features/settings/main/startup-environment.js";
import { registerSettingsIpc } from "../../features/settings/main/settings-ipc.js";
import { FirebaseAuthService } from "../../features/authentication/main/firebase-auth.js";
import { LocalAiService } from "../../features/ai/main/local-ai.js";
import { AiMigrationJobManager } from "../../features/ai/main/ai-migration-jobs.js";
import { createDynamicPreviewValidator } from "../../features/ai/main/dynamic-preview-validation.js";
import { DynamicQuestionAiJobManager } from "../../features/ai/main/dynamic-question-ai-jobs.js";
import { PublishJobManager } from "../../features/jobs/main/publish-jobs.js";
import { WebDeploymentJobManager } from "../../features/deployment/main/web-deployment-jobs.js";
import { FullReleaseJobManager } from "../../features/deployment/main/full-release-jobs.js";
import { firebaseCliAccess, openFirebaseCliLogin } from "../../features/deployment/main/firebase-cli-access.js";
import { getGoAppRuntimeConfig, getGoDesignRuntimeConfig, getGoWebProductionRuntimeConfig, LocalWebRuntimeManager } from "../../features/deployment/main/local-web-runtime.js";
import { registerWebGitIpc, WebGitService } from "../../features/deployment/main/web-git.js";
import { WebGitJobManager } from "../../features/deployment/main/web-git-jobs.js";
import { getGoAppNativeConfig, NativeDeploymentJobManager } from "../../features/deployment/main/native-deployment-jobs.js";
import { registerBackgroundJobsIpc } from "../../features/jobs/main/background-jobs-ipc.js";
import { JobSourceRoutes } from "../../features/jobs/main/job-source-routes.js";
import { registerAiIpc } from "../../features/ai/main/ai-ipc.js";
import { registerImagePdfIpc } from "../../features/image-pdf/main/image-pdf-ipc.js";
import { registerAuthIpc } from "../../features/authentication/main/auth-ipc.js";
import { registerLegacyQuizIpc } from "../../features/topics/main/legacy-quiz-ipc.js";
import { registerTopicResourcesIpc } from "../../features/topics/main/topic-resources-ipc.js";
import { registerContentV2CrudIpc } from "../../features/topics/main/content-v2-crud-ipc.js";
import { registerContestScheduleIpc } from "../../features/topics/main/contest-schedule-ipc.js";
import { registerContestCoverageIpc } from "../../features/topics/main/contest-coverage-ipc.js";
import { registerContentV2PublishingIpc } from "../../features/topics/main/content-v2-publishing-ipc.js";
import { FirestorePublishingService } from "../../features/topics/main/firestore-publishing.js";
import { QuestionFeedbackSyncService } from "../../features/topics/main/question-feedback-sync.js";
import { registerQuestionFeedbackIpc } from "../../features/topics/main/question-feedback-ipc.js";
import { registerPaymentPackagesIpc } from "../../features/payment-packages/main/payment-packages-ipc.js";
import { GetGoAccessPolicyService } from "../../features/payment-packages/main/access-policy-service.js";
import { registerBillingOrdersIpc } from "../../features/payment-orders/main/billing-orders-ipc.js";
import { registerMemberManagementIpc } from "../../features/members/main/member-management-ipc.js";
import { registerContentSafetyIpc } from "../../features/content-safety/main/content-safety-ipc.js";
import { registerAvatarSetIpc } from "../../features/avatar-sets/main/avatar-set-ipc.js";
import { ContentV3DeployService } from "../../features/content-v3-deploy/main/v3-deploy-service.js";
import { registerContentV3DeployIpc } from "../../features/content-v3-deploy/main/v3-deploy-ipc.js";
import { registerV2FormatDeployIpc } from "../../features/content-v2-format-deploy/main/v2-format-deploy-ipc.js";
import { registerMarketPreviewIpc } from "../../features/market-preview/main/market-preview-ipc.js";
import { LocalMarketService } from "../../features/market-preview/main/local-market-service.js";
import { MarketPreviewService } from "../../features/market-preview/main/market-preview-service.js";
import { V2FormatDeployService } from "../../features/content-v2-format-deploy/main/v2-format-deploy-service.js";
import { registerScreenshotProjectIpc } from "../../features/screenshot-manager/main/screenshot-project-ipc.js";
import { registerDesignProjectIpc } from "../../features/design-projects/main/design-project-ipc.js";
import { registerAmcImportIpc } from "../../features/amc-import/main/amc-import-ipc.js";
import { SourcePdfSyncJobManager } from "../../features/source-pdf-sync/main/source-pdf-sync-jobs.js";
import { registerSourcePdfsIpc } from "../../features/source-pdf-sync/main/source-pdfs-ipc.js";
import { registerSourceSitesIpc } from "../../features/source-sites/main/source-sites-ipc.js";
import { renderPageLinks, sessionFetch } from "../../features/source-sites/main/browser-page-links.js";
import { assertRepositoryContentSafe, setContentSafetyWarningHandler } from "../../features/content-safety/repository/content-safety-repository.js";
import {
  GETGO_TOOLS_PROTOCOL,
  routeFromGetGoToolsArguments,
  routeFromGetGoToolsUrl,
} from "../../shared/domain/app-deep-link.js";
import { describeDiagnosticError } from "../../shared/domain/diagnostic-error.js";
import { createPersistedWindow } from "../../shared/main/persisted-window.js";
import { forwardPdfViewerShortcuts } from "./pdf-viewer-shortcuts.js";

const environmentRoot = app.isPackaged ? process.resourcesPath : app.getAppPath();
const privateEnvironmentPath = app.isPackaged
  ? path.join(app.getPath("userData"), ".env")
  : path.join(environmentRoot, ".env");
loadEnvironment({ path: path.join(environmentRoot, ".env.example") });
loadEnvironment({
  path: privateEnvironmentPath,
  override: true,
});

const productName = "GetGo Tools";
const processStartedAt = Date.now();
const runId = process.env.GETGO_TOOLS_RUN_ID || randomUUID();
const sessionId = randomUUID();
app.setName(productName);
process.title = productName;

const startupLogDirectory = path.join(app.getPath("userData"), "startup-logs");
const startupLogFile = path.join(
  startupLogDirectory,
  `startup-${new Date(processStartedAt).toISOString().replace(/[:.]/g, "-")}-${process.pid}.jsonl`,
);
const checkpointPath = path.join(startupLogDirectory, app.isPackaged ? "last-packaged-run.json" : "last-dev-run.json");
const checkpoint = { runId, sessionId, pid: process.pid, logFile: startupLogFile };
type RunCheckpoint = typeof checkpoint & { exitCode?: number };

function startupLog(stage: string, details: Record<string, unknown> = {}) {
  const elapsedMs = Date.now() - processStartedAt;
  try {
    appendFileSync(startupLogFile, JSON.stringify({
      product: productName, runId, sessionId, pid: process.pid,
      stage, elapsedMs, at: new Date().toISOString(), details,
    }) + "\n");
  } catch (error) {
    console.warn("[GetGo Tools] Could not write startup log", error);
  }
  if (stage !== "Renderer console") {
    console.info(`[GetGo Tools][Startup][+${elapsedMs}ms] ${stage}`, details);
  }
}

function readCheckpoint(): RunCheckpoint | undefined {
  try {
    return JSON.parse(readFileSync(checkpointPath, "utf8")) as RunCheckpoint;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT")
      console.warn("[GetGo Tools] Could not read last run", error);
  }
}

function writeCheckpoint(value: RunCheckpoint) {
  try {
    const temporaryPath = `${checkpointPath}.${sessionId}.tmp`;
    writeFileSync(temporaryPath, JSON.stringify(value));
    renameSync(temporaryPath, checkpointPath);
  } catch (error) {
    console.warn("[GetGo Tools] Could not record run checkpoint", error);
  }
}

function isProcessRunning(pid: number) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

try {
  mkdirSync(startupLogDirectory, { recursive: true });
} catch (error) {
  console.warn("[GetGo Tools] Could not create startup log directory", error);
}
startupLog("Process started", {
  platform: process.platform, packaged: app.isPackaged,
  logFile: startupLogFile, launcherLogFile: process.env.GETGO_TOOLS_LAUNCH_LOG,
});
const previous = readCheckpoint();
if (previous && previous.exitCode === undefined && !isProcessRunning(previous.pid))
  startupLog("Previous run ended without an exit record", previous);
writeCheckpoint(checkpoint);

process.on("uncaughtExceptionMonitor", (error, origin) => {
  startupLog("Uncaught exception", { origin, error: describeDiagnosticError(error) });
});
// Last resort: a throw inside an event handler (one no job's try/catch can reach) is written to the startup log
// above and to the terminal here, and Tools keeps running, as Electron would, but without a modal dialog that
// stops everything until someone clicks it. Bugs found this way are still fixed where they are thrown.
process.on("uncaughtException", error => {
  console.error("[GetGo Tools] Uncaught exception (logged; Tools keeps running)", error);
});
function finishRun(exitCode: number) {
  if (readCheckpoint()?.sessionId === sessionId)
    writeCheckpoint({ ...checkpoint, exitCode });
}
process.on("exit", code => {
  startupLog("Node process exiting", { code });
  finishRun(code);
});
app.on("child-process-gone", (_event, details) => startupLog("Electron child process gone", { ...details }));
app.on("quit", (_event, exitCode) => {
  startupLog("Electron quit", { exitCode });
  finishRun(exitCode);
});

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const appIconPath = app.isPackaged
  ? path.join(currentDirectory, "../../renderer/icons/getgo-app-icon.png")
  : path.join(app.getAppPath(), "src/renderer/public/icons/getgo-app-icon.png");
let mainWindow: BrowserWindow | null = null;
let firebaseAuth: FirebaseAuthService | null = null;
let isQuitting = false;
let rendererRecoveryTimer: NodeJS.Timeout | null = null;
let rendererRecoveryAttempts: number[] = [];
let relaunchScheduled = false;
let pendingDeepLinkRoute = routeFromGetGoToolsArguments(process.argv);
// Dev only: GETGO_TOOLS_CDP_PORT opens a DevTools protocol port so scripts can measure page loads.
if (!app.isPackaged && process.env.GETGO_TOOLS_CDP_PORT)
  app.commandLine.appendSwitch("remote-debugging-port", process.env.GETGO_TOOLS_CDP_PORT);

const rendererRecoveryWindowMs = 60_000;
const maxRendererRecoveryAttempts = 3;

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) app.quit();
else
  app.on("second-instance", (_event, commandLine) => {
    const route = routeFromGetGoToolsArguments(commandLine);
    if (route) openDeepLinkRoute(route);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

const protocolArguments = process.defaultApp && process.argv[1]
  ? [path.resolve(process.argv[1])]
  : undefined;
app.setAsDefaultProtocolClient(
  GETGO_TOOLS_PROTOCOL,
  protocolArguments ? process.execPath : undefined,
  protocolArguments,
);
app.on("open-url", (event, url) => {
  event.preventDefault();
  const route = routeFromGetGoToolsUrl(url);
  if (route) openDeepLinkRoute(route);
});

function openDeepLinkRoute(route: string): void {
  const window = mainWindow;
  if (!window || window.isDestroyed() || window.webContents.isLoadingMainFrame()) {
    pendingDeepLinkRoute = route;
    return;
  }
  window.webContents.send("app:open-route", route);
}

async function createWindow(): Promise<void> {
  startupLog("Creating main window");
  const windowBackground = () => nativeTheme.shouldUseDarkColors ? "#020617" : "#f8fafc";
  mainWindow = await createPersistedWindow("main", {
    width: 1420,
    height: 900,
    minWidth: 1000,
    minHeight: 680,
    title: productName,
    icon: appIconPath,
    show: true,
    backgroundColor: windowBackground(),
    webPreferences: {
      preload: path.join(currentDirectory, "../../preload/preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
    },
  });
  mainWindow.on("closed", () => {
    if (rendererRecoveryTimer) clearTimeout(rendererRecoveryTimer);
    rendererRecoveryTimer = null;
    mainWindow = null;
  });
  const syncWindowTheme = () => mainWindow?.setBackgroundColor(windowBackground());
  nativeTheme.on("updated", syncWindowTheme);
  mainWindow.once("closed", () => nativeTheme.off("updated", syncWindowTheme));
  mainWindow.webContents.on("will-attach-webview", (event, webPreferences, params) => {
    if (!isAllowedEmbeddedBrowserUrl(params.src)) {
      event.preventDefault();
      return;
    }
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
  });
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  const loadRenderer = async (clearDevelopmentCache = false): Promise<void> => {
    const window = mainWindow;
    if (!window || window.isDestroyed()) return;
    if (devUrl) {
      if (clearDevelopmentCache) await window.webContents.session.clearCache();
      await window.loadURL(devUrl);
      return;
    }
    await window.loadFile(path.join(currentDirectory, "../../renderer/index.html"));
  };
  const recoverRenderer = (trigger: string, details: Record<string, unknown>): void => {
    if (isQuitting || relaunchScheduled || rendererRecoveryTimer) return;
    const now = Date.now();
    rendererRecoveryAttempts = rendererRecoveryAttempts.filter(
      attemptedAt => now - attemptedAt < rendererRecoveryWindowMs,
    );
    startupLog("Renderer recovery requested", {
      trigger,
      attempt: rendererRecoveryAttempts.length + 1,
      ...details,
    });
    if (rendererRecoveryAttempts.length >= maxRendererRecoveryAttempts) {
      relaunchScheduled = true;
      if (devUrl) {
        // In development the renderer comes from the Vite dev server, which a relaunch cannot
        // bring back. Relaunching here loops forever once dev:run is gone, so quit instead.
        startupLog("Renderer recovery exhausted; quitting (dev server unreachable)", {
          trigger,
          attempts: rendererRecoveryAttempts.length,
        });
        setTimeout(() => app.exit(0), 500);
        return;
      }
      startupLog("Renderer recovery exhausted; relaunching application", {
        trigger,
        attempts: rendererRecoveryAttempts.length,
      });
      setTimeout(() => {
        startupLog("Relaunch requested", { reason: "renderer recovery" });
        app.relaunch();
        app.exit(0);
      }, 500);
      return;
    }
    rendererRecoveryAttempts.push(now);
    rendererRecoveryTimer = setTimeout(() => {
      rendererRecoveryTimer = null;
      void loadRenderer(true)
        .then(() => startupLog("Renderer recovery load completed", { trigger }))
        .catch(cause => {
          startupLog("Renderer recovery load failed", {
            trigger,
            message: cause instanceof Error ? cause.message : String(cause),
          });
          recoverRenderer("recovery-load-failed", { previousTrigger: trigger });
        });
    }, 500);
  };
  mainWindow.webContents.on("console-message", event => {
    const { level, message, lineNumber, sourceId } = event;
    const diagnosticPrefix = "[GetGo Tools][Dynamic preview] ";
    if (message.startsWith(diagnosticPrefix)) {
      try {
        startupLog("Dynamic preview failed", JSON.parse(message.slice(diagnosticPrefix.length)));
        return;
      } catch {
        // Keep the original console message if Chromium truncated the diagnostic.
      }
    }
    if (level === "error" || message.startsWith("[GetGo Tools][Renderer startup]") || message.startsWith("[GetGo Tools][Question review]"))
      startupLog("Renderer console", { level, message, line: lineNumber, sourceId });
  });
  mainWindow.webContents.once("did-finish-load", () => {
    startupLog("Renderer finished loading");
    if (pendingDeepLinkRoute) {
      mainWindow?.webContents.send("app:open-route", pendingDeepLinkRoute);
      pendingDeepLinkRoute = null;
    }
  });
  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    startupLog("Renderer process gone", {
      reason: details.reason,
      exitCode: details.exitCode,
    });
    recoverRenderer("render-process-gone", {
      reason: details.reason,
      exitCode: details.exitCode,
    });
  });
  mainWindow.webContents.on(
    "did-fail-load",
    (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return;
      startupLog("Renderer failed loading", {
        errorCode,
        errorDescription,
        validatedURL,
      });
      recoverRenderer("did-fail-load", {
        errorCode,
        errorDescription,
        validatedURL,
      });
    },
  );
  // A rebuilt Vite dependency may retain a URL previously cached by Electron.
  // Clear HTTP cache for development only; preserve cookies/auth/storage.
  if (devUrl) void loadRenderer(true)
    .catch(cause => {
      const message = cause instanceof Error ? cause.message : String(cause);
      startupLog("Development renderer load failed", { message });
      recoverRenderer("initial-load-failed", { message });
    });
  else void loadRenderer().catch(cause => {
    const message = cause instanceof Error ? cause.message : String(cause);
    startupLog("Packaged renderer load failed", { message });
    recoverRenderer("initial-load-failed", { message });
  });
}

const isAllowedEmbeddedBrowserUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:")
      && (["localhost", "127.0.0.1", "::1"].includes(url.hostname)
        || (url.protocol === "https:" && url.hostname === "artofproblemsolving.com"));
  } catch {
    return false;
  }
};

app.on("web-contents-created", (_event, contents) => {
  forwardPdfViewerShortcuts(contents);
  if (contents.getType() !== "webview") return;
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event, navigationUrl) => {
    if (!isAllowedEmbeddedBrowserUrl(navigationUrl)) event.preventDefault();
  });
});

app.whenReady().then(async () => {
  startupLog("Electron ready");
  if (process.platform === "darwin") app.dock?.setIcon(appIconPath);
  const settings = new SettingsStore(app.getPath("userData"), app.getAppPath());
  // Before any handler is registered: every job remembers the page that started it.
  new JobSourceRoutes(path.join(app.getPath("userData"), "job-source-routes.json")).install(ipcMain);
  const startupEnvironment = new StartupEnvironmentService(
    app.getAppPath(),
    privateEnvironmentPath,
    !app.isPackaged && process.env.GETGO_MOCK_STARTUP_ISSUES === "all",
  );
  const repositoryRoot = async (): Promise<string> => {
    const current = await settings.read();
    if (!current.repositoryPath)
      throw new Error("Choose a quiz repository first.");
    return current.repositoryPath;
  };
  const loadLegacyFiles = async (requestedPath?: string) => {
    const root = requestedPath ?? await repositoryRoot();
    return loadLegacyOverviewFromFiles(root, { inspectQuestionRecords: false, lightweight: true, includeContentV2: false });
  };
  const replaceQuiz = async (_root: string, _manifestPath: string) => loadLegacyFiles();
  const settingsStartedAt = Date.now();
  const initialSettings = await settings.read();
  nativeTheme.themeSource = initialSettings.appearance;
  startupLog("Settings loaded", {
    durationMs: Date.now() - settingsStartedAt,
    hasRepository: Boolean(initialSettings.repositoryPath),
  });
  // Register the boot-critical handlers before loading the renderer. The
  // remaining feature handlers can finish registering while the loading page
  // is already visible.
  ipcMain.handle("settings:get", () => settings.read());
  ipcMain.handle("appearance:get", async () => ({ source: (await settings.read()).appearance, dark: nativeTheme.shouldUseDarkColors }));
  ipcMain.handle("appearance:set", async (_event, source: unknown) => {
    if (source !== "system" && source !== "light" && source !== "dark") throw new Error("Invalid appearance.");
    nativeTheme.themeSource = source;
    await settings.update({ appearance: source });
    return { source: nativeTheme.themeSource, dark: nativeTheme.shouldUseDarkColors };
  });
  ipcMain.handle("startup-environment:check", (_event, mockIssues: unknown) => {
    const preview = !app.isPackaged && mockIssues === true;
    return preview
      ? new StartupEnvironmentService(app.getAppPath(), privateEnvironmentPath, true).check()
      : startupEnvironment.check();
  });
  ipcMain.handle("startup-environment:open-configuration", async () => {
    await startupEnvironment.ensureConfigurationFile();
    shell.showItemInFolder(privateEnvironmentPath);
  });
  ipcMain.handle("firebase-cli:access", () => firebaseCliAccess());
  ipcMain.handle("firebase-cli:login", (_event, reauthenticate: unknown) => openFirebaseCliLogin(app.getAppPath(), reauthenticate === true));
  ipcMain.handle("startup-environment:resolve-repository", async (_event, checkId: unknown, preview: unknown) => {
    if (typeof checkId !== "string") throw new Error("Invalid repository check.");
    const repository = startupEnvironment.repository(checkId);
    if (!repository) throw new Error("Unknown repository check.");
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: `Select ${repository.label}`,
      properties: ["openDirectory"],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const selectedPath = path.resolve(result.filePaths[0]);
    if (preview === true) {
      if (app.isPackaged) throw new Error("Environment previews are available only in development.");
      await startupEnvironment.validateRepositoryPath(checkId, selectedPath);
      return { readiness: await new StartupEnvironmentService(app.getAppPath(), privateEnvironmentPath, true).check() };
    }
    await startupEnvironment.setRepositoryPath(checkId, selectedPath);
    if (checkId === "repository-quizzes") await settings.update({ repositoryPath: selectedPath });
    return { readiness: await startupEnvironment.check(), requiresRestart: true };
  });
  ipcMain.handle("startup-environment:save-secret", async (_event, checkId: unknown, value: unknown) => {
    if (typeof checkId !== "string" || typeof value !== "string") throw new Error("Invalid secret configuration.");
    await startupEnvironment.setSecret(checkId, value);
    return { readiness: await startupEnvironment.check(), requiresRestart: true };
  });
  ipcMain.handle("startup-environment:install", async (_event, checkId: unknown) => {
    if (typeof checkId !== "string") throw new Error("Invalid dependency check.");
    await startupEnvironment.install(checkId);
    return { readiness: await startupEnvironment.check() };
  });
  ipcMain.handle(
    "legacy:overview:load",
    async (_event, requestedPath?: string) => {
      const current = await settings.read();
      const repositoryPath = requestedPath ?? current.repositoryPath;
      if (!repositoryPath) throw new Error("Choose a quiz repository first.");
      const snapshot = await loadLegacyFiles(repositoryPath);
      await settings.update({ repositoryPath: snapshot.repositoryPath });
      return snapshot;
    },
  );
  // Create the renderer immediately. Feature pages read their own folders on demand.
  await createWindow();
  firebaseAuth = new FirebaseAuthService(
    app.getPath("userData"),
    async () => (await settings.read()).environment,
  );
  const publishing = new FirestorePublishingService(firebaseAuth);
  const questionFeedbackSync = new QuestionFeedbackSyncService(firebaseAuth);
  // Each manager gets its own copy because profile changes are applied per manager.
  const aiConfiguration = () => ({
    apiKey: process.env.GETGO_AI_OPENAI_API_KEY ?? process.env.OPENAI_API_KEY,
    model: process.env.GETGO_AI_OPENAI_MODEL,
    workspacePath: app.getAppPath(),
    profile: initialSettings.aiProfile,
    cliProvider: async () => (await settings.read()).aiCliProvider,
  });
  const localAi = new LocalAiService(aiConfiguration());
  const aiMigrationJobs = new AiMigrationJobManager(app.getPath("userData"), aiConfiguration(), repositoryRoot,
    createDynamicPreviewValidator(ipcMain, () => mainWindow?.webContents));
  const dynamicQuestionAiJobs = new DynamicQuestionAiJobManager(app.getPath("userData"), aiConfiguration(),
    repositoryRoot, createDynamicPreviewValidator(ipcMain, () => mainWindow?.webContents));
  aiMigrationJobs.handOffRejected = item => dynamicQuestionAiJobs.handOffRejected(item);
  const publishJobs = new PublishJobManager(app.getPath("userData"));
  const webDeploymentJobs = new WebDeploymentJobManager(
    app.getPath("userData"),
    app.getAppPath(),
  );
  const localWebRuntime = new LocalWebRuntimeManager(
    app.getAppPath(),
    app.getPath("userData"),
  );
  localWebRuntime.setPreferredProtocol(initialSettings.localWebProtocol);
  const localWebProductionRuntime = new LocalWebRuntimeManager(
    app.getAppPath(),
    app.getPath("userData"),
    getGoWebProductionRuntimeConfig,
  );
  localWebProductionRuntime.setPreferredProtocol(initialSettings.localWebProtocol);
  const localAppRuntime = new LocalWebRuntimeManager(
    app.getAppPath(),
    app.getPath("userData"),
    getGoAppRuntimeConfig,
  );
  const localDesignRuntime = new LocalWebRuntimeManager(
    app.getAppPath(),
    app.getPath("userData"),
    getGoDesignRuntimeConfig,
  );
  const nativeDeploymentJobs = new NativeDeploymentJobManager(
    app.getPath("userData"),
    app.getAppPath(),
  );
  const fullReleaseJobs = new FullReleaseJobManager(
    app.getPath("userData"),
    app.getAppPath(),
  );
  const appNativeRuntimeJobs = new NativeDeploymentJobManager(
    app.getPath("userData"),
    app.getAppPath(),
    getGoAppNativeConfig,
  );
  const webGit = new WebGitService(app.getAppPath(), async () => (await settings.read()).aiCliProvider ?? "auto",
    path.join(app.getPath("userData"), "web-git-summaries.json"));
  const webGitJobs = new WebGitJobManager(app.getPath("userData"), webGit, localWebRuntime);
  registerWebGitIpc(ipcMain, webGit, webGitJobs);
  const amcImportJobs = registerAmcImportIpc(ipcMain, { repositoryRoot, userDataPath: app.getPath("userData") });
  startupLog("Background services initialized");
  ipcMain.handle("app:restart", () => {
    if (!app.isPackaged && process.env.VITE_DEV_SERVER_URL) {
      mainWindow?.reload();
      return;
    }
    startupLog("Relaunch requested", { reason: "restart command" });
    app.relaunch();
    app.exit(0);
  });
  registerImagePdfIpc(ipcMain);
  registerAuthIpc(ipcMain, firebaseAuth);
  registerSourcePdfsIpc(ipcMain, repositoryRoot);
  const sourcePdfSyncJobs = new SourcePdfSyncJobManager(app.getPath("userData"), repositoryRoot, renderPageLinks, sessionFetch);
  void sourcePdfSyncJobs.resumeInterrupted().catch(() => undefined);
  registerSourceSitesIpc(ipcMain, repositoryRoot, sourcePdfSyncJobs, async () => (await dynamicQuestionAiJobs.list()).jobs);
  registerAiIpc(ipcMain, localAi, aiMigrationJobs, dynamicQuestionAiJobs, repositoryRoot);
  const contestScheduleJobs = registerContestScheduleIpc(ipcMain, { userDataPath: app.getPath("userData"), preference: async () => (await settings.read()).aiCliProvider ?? "auto" });
  const backgroundJobsSnapshot = registerBackgroundJobsIpc(
    ipcMain, aiMigrationJobs, dynamicQuestionAiJobs, publishJobs, webDeploymentJobs, nativeDeploymentJobs, fullReleaseJobs, localWebRuntime,
    appNativeRuntimeJobs, localAppRuntime, localDesignRuntime, localWebProductionRuntime,
    amcImportJobs, settings, sourcePdfSyncJobs, repositoryRoot, webGitJobs, contestScheduleJobs,
  );
  ipcMain.handle(
    "publishing:quiz",
    async (_event, contestId: unknown, quizId: unknown) => {
      if (
        typeof contestId !== "string" ||
        typeof quizId !== "string" ||
        !/^[a-z0-9_-]+$/i.test(contestId) ||
        !/^[a-z0-9_-]+$/i.test(quizId)
      )
        throw new Error("Invalid quiz selection.");
      const current = await settings.read();
      if (!current.repositoryPath)
        throw new Error("Choose a quiz repository first.");
      const snapshot = await loadLegacyFiles(current.repositoryPath);
      const quiz = snapshot.quizzes.find(
        (item) => item.contest === contestId && item.id === quizId,
      );
      if (!quiz) throw new Error("The selected quiz was not found.");
      const records = await loadQuizQuestions(quiz.manifestPath);
      if (!records.length)
        throw new Error("This quiz has no question data to publish.");
      const contest = snapshot.contests.find((item) => item.id === contestId);
      const payload = createPublishPayloadFromQuestions(quiz, records, contest);
      await assertRepositoryContentSafe(current.repositoryPath, `Quiz “${quiz.title}”`, payload);
      return publishJobs.track(
        {
          name: `Publish · ${quiz.title}`,
          description: `Publish ${payload.quiz.questionCount} questions to Firebase`,
          route: `/quizzes/contests/${encodeURIComponent(contestId)}/quizzes/${encodeURIComponent(quizId)}?tab=publish`,
        },
        async (control) => {
          const result = await publishing.publish(quiz, payload, control);
          await recordPublishedHash(
            quiz.manifestPath,
            result.contentHash,
            result.publishedAt,
          );
          return result;
        },
      );
    },
  );
  ipcMain.handle("repository:choose", async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      properties: ["openDirectory"],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const repositoryPath = path.resolve(result.filePaths[0]);
    await settings.update({ repositoryPath });
    return repositoryPath;
  });
  registerTopicResourcesIpc(ipcMain, { mainWindow: mainWindow!, repositoryRoot, publishing, publishJobs, backgroundJobsSnapshot, firebaseAuth });
  registerContentV2CrudIpc(ipcMain, { repositoryRoot });
  registerContestCoverageIpc(ipcMain, { repositoryRoot, quizCountsFile: path.join(app.getPath("userData"), "contest-quiz-counts.json") });
  registerContentV2PublishingIpc(ipcMain, { repositoryRoot, publishing, publishJobs, firebaseAuth });
  registerQuestionFeedbackIpc(ipcMain, { repositoryRoot, sync: questionFeedbackSync });
  registerPaymentPackagesIpc(ipcMain, {
    repositoryRoot,
    publishing,
    accessPolicy: new GetGoAccessPolicyService(firebaseAuth),
    targetEnvironment: async () => (await firebaseAuth!.publishingTarget()).environment,
    firebaseAuth,
    releases: fullReleaseJobs,
    toolsRoot: app.getAppPath(),
  });
  registerBillingOrdersIpc(ipcMain, firebaseAuth);
  registerMemberManagementIpc(ipcMain, firebaseAuth);
  registerContentSafetyIpc(ipcMain, repositoryRoot);
  registerAvatarSetIpc(ipcMain, { mainWindow: mainWindow!, appPath: app.getAppPath(), firebase: firebaseAuth });
  const contentV3Deploy = new ContentV3DeployService({ auth: firebaseAuth, jobs: publishJobs, repositoryRoot, toolsRoot: app.getAppPath(), userDataPath: app.getPath("userData") });
  registerContentV3DeployIpc(ipcMain, contentV3Deploy);
  const v2FormatDeploy = new V2FormatDeployService({ auth: firebaseAuth, publishing, jobs: publishJobs, repositoryRoot, toolsRoot: app.getAppPath(), catalog: () => contentV3Deploy.catalog() });
  registerV2FormatDeployIpc(ipcMain, v2FormatDeploy);
  registerMarketPreviewIpc(ipcMain, new MarketPreviewService(firebaseAuth), v2FormatDeploy, contentV3Deploy, new LocalMarketService(() => contentV3Deploy.catalog()));
  registerScreenshotProjectIpc(ipcMain, app.getAppPath());
  registerDesignProjectIpc(ipcMain, app.getAppPath(), { apiKey: process.env.GETGO_AI_OPENAI_API_KEY ?? process.env.OPENAI_API_KEY, model: process.env.GETGO_AI_OPENAI_MODEL, imageModel: process.env.GETGO_AI_OPENAI_IMAGE_MODEL });
  setContentSafetyWarningHandler((warning) => mainWindow?.webContents.send("content-safety:warning", warning));
  registerSettingsIpc(ipcMain, settings, localAi, aiMigrationJobs);
  registerLegacyQuizIpc(ipcMain, { settings, loadLegacyFiles, replaceQuiz });
  startupLog("IPC handlers registered");
  startupLog("Startup complete", { logFile: startupLogFile });
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  isQuitting = true;
  startupLog("Electron before quit");
});
