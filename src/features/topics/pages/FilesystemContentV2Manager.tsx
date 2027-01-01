import { useEffect, useRef, useState } from "react";
import type { AppSettings, RepositoryViewData, SpeechLanguage, SpeechLanguageSettings } from "../../../shared/domain/models";
import { PageLoading } from "../../../shared/ui";
import { cacheContentV2Route, cachedContentV2Route } from "../domain/content-v2-route-cache";
import { ContentV2QuizManager } from "./ContentV2QuizManager";
import { V3FolderContentsTable } from "./quiz-manager/V3FolderContentsTable";
import { useNextRoundColumn } from "./quiz-manager/useNextRoundColumn";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { groupPathFromManagerRoute, topicIdFromManagerRoute } from "../domain/content-manager-route";

type Props = {
  locale: AppSettings["locale"];
  environment: AppSettings["environment"];
  speechSettings: AppSettings["speech"];
  initialRoute: string;
  onRouteChange(route: string, options?: { reopen?: boolean }): void;
  onOpenJobs(): void;
  onBackActionChange(action: (() => void) | null): void;
  onSpeechSettingsChange(language: SpeechLanguage, settings: SpeechLanguageSettings): Promise<void>;
  version?: "v1" | "v2";
  dataset?: "v2" | "v3";
};

function managerData(data: Awaited<ReturnType<typeof window.getgo.loadContentV2Route>>): RepositoryViewData {
  return {
    repositoryPath: data.repositoryPath,
    loadedAt: data.loadedAt,
    contests: [],
    quizzes: [],
    issues: data.content.issues,
    contentV2: data.content,
  };
}

export function FilesystemContentV2Manager(props: Props) {
  const dataset = props.dataset ?? "v2";
  useEffect(() => {
    if (dataset !== "v3") return;
    const current = new URL(props.initialRoute, "https://getgo.local");
    if (!current.pathname.startsWith("/topics/folders/")) return;
    props.onRouteChange(`${current.pathname.replace("/topics/folders/", "/topics/")}${current.search}${current.hash}`);
  }, [dataset, props.initialRoute, props.onRouteChange]);
  const initialTopicId = dataset === "v3" && !new URL(props.initialRoute, "https://getgo.local").pathname.includes("/quizzes/")
    ? undefined
    : topicIdFromManagerRoute(props.initialRoute);
  const groupPath = dataset === "v3" ? groupPathFromManagerRoute(props.initialRoute) : undefined;
  const url = new URL(props.initialRoute, "https://getgo.local");
  const pdfImport = url.searchParams.get("pdfImport");
  const requestedQuizId = /^\/topics\/[^/]+\/quizzes\/([^/]+)/.exec(url.pathname)?.[1];
  const localeRef = useRef(props.locale);
  localeRef.current = props.locale;
  const [loaded, setLoaded] = useState<{
    environment: AppSettings["environment"];
    data: RepositoryViewData;
  } | null>(() => {
    const cached = dataset === "v3" ? null : cachedContentV2Route(props.environment, initialTopicId);
    return cached ? { environment: props.environment, data: managerData(cached) } : null;
  });
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setError(null);
    const cached = dataset === "v3" ? null : cachedContentV2Route(props.environment, initialTopicId);
    setLoaded(cached ? { environment: props.environment, data: managerData(cached) } : null);
    // A detail route reads only its topic folder. Never load the repository
    // overview first: doing both creates avoidable work and delays two-quiz
    // topics behind hundreds of unrelated quiz manifests.
    void window.getgo.loadContentV2Route(initialTopicId, dataset, undefined, groupPath).then((next) => {
      const translations = localeRef.current === "vi" ? vi : en;
      if (dataset === "v3" && next.dataset !== "v3")
        throw new Error(translations.contentV3Migration.workspaceUnavailable);
      if (dataset === "v2") cacheContentV2Route(props.environment, next, initialTopicId);
      if (active && pdfImport && requestedQuizId && !next.content.quizzes.some(
        quiz => quiz.topicId === initialTopicId && quiz.id === requestedQuizId,
      )) {
        setError(translations.pdfReimport.resultMissing);
        return;
      }
      if (active) {
        setLoaded({
          environment: props.environment,
          data: managerData(next),
        });
      }
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => { active = false; };
  }, [initialTopicId, props.environment, pdfImport, requestedQuizId, dataset]);
  const v3FolderPath = url.pathname.replace(/^\/topics\/?/, "").split("/").filter(Boolean).map(decodeURIComponent).join("/");
  const nextRoundColumn = useNextRoundColumn(props.locale, dataset === "v3" ? v3FolderPath : dataset);
  const data = loaded?.environment === props.environment ? loaded.data : null;
  if (error) return <div className="ui-error-frame">{error}</div>;
  // The manager resolves its initial route at mount time. A cached topic
  // without the newly imported quiz would resolve the link to the topic page.
  const awaitingImportedQuiz = pdfImport && requestedQuizId && !data?.contentV2.quizzes.some(
    quiz => quiz.topicId === initialTopicId && quiz.id === requestedQuizId,
  );
  // A Content V3 folder level keeps its ready layout while it loads: the folder table's columns with skeleton rows
  // (the route header already shows the folder's trail).
  if (!data && dataset === "v3" && !url.pathname.includes("/quizzes/")) return <section className="manager">
    <V3FolderContentsTable locale={props.locale} snapshot={null} rootRoute="" onRouteChange={() => undefined} extraColumns={nextRoundColumn}
      currentPath={v3FolderPath} />
  </section>;
  if (!data || awaitingImportedQuiz) return <PageLoading label={props.locale === "vi" ? "Đang tải chủ đề" : "Loading topics"} />;
  return <ContentV2QuizManager
    {...props}
    snapshot={data}
    onSnapshotChange={(next) => setLoaded({ environment: props.environment, data: next })}
  />;
}
