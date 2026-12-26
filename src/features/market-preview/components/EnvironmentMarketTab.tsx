import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { BookOpen, RefreshCw } from "lucide-react";
import type { AppSettings } from "../../../shared/domain/models";
import type { EnvironmentTarget } from "../../../shared/domain/environments";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { ContentV3QuizPreview } from "../../v2/components/ContentV3QuizPreview";
import { EnvironmentSignInBanner, NotSignedInStatus, useEnvironmentSignIn } from "../../v2/components/EnvironmentSignIn";
import { groupMarketTopics, marketPlace, marketText, otherContest, type MarketCatalog, type MarketQuiz, type MarketTopic } from "../domain/market-catalog";
import { cardSkeletons, gradesLabel, levelLabel, MarketRoundsAndQuizzes, MarketSummary } from "./MarketBrowser";

/** Last lists per environment, so moving between levels and coming back shows them at once. */
const catalogCache = new Map<EnvironmentTarget, MarketCatalog>();
const quizCache = new Map<string, MarketQuiz[]>();
const quizKey = (target: EnvironmentTarget, topic: MarketTopic) => `${target}/${topic.id}`;
const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

/**
 * What students find on one environment, read live from its Firebase: contests, then a contest's grades, then that
 * grade's rounds and quizzes, by the same rules as the app. The route holds the place:
 * /v2/environments/<env>/<contest>/<grade>?tab=market&round=<id>[&topic=<id>&quiz=<id>]. It only reads.
 */
export function EnvironmentMarketTab({ locale, target, projectId, route, root, title, tabs, onNavigate }: {
  locale: AppSettings["locale"]; target: EnvironmentTarget; projectId: string | null;
  route: string; root: string; title: string; tabs: ReactNode; onNavigate(route: string): void;
}) {
  const copy = (locale === "vi" ? vi : en).marketPreview;
  const url = new URL(route, "app://getgo");
  const path = url.pathname.slice(root.length).split("/").filter(Boolean).map(decodeURIComponent);
  const topicId = url.searchParams.get("topic");
  const quizId = url.searchParams.get("quiz");
  const signIn = useEnvironmentSignIn(target, projectId);
  const [catalog, setCatalog] = useState<MarketCatalog | null>(() => catalogCache.get(target) ?? null);
  const [quizzes, setQuizzes] = useState<Record<string, MarketQuiz[]>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);

  const load = useCallback(async () => {
    const current = ++request.current;
    setLoading(true); setError(null);
    try {
      const next = await window.getgo.getMarketCatalog(target);
      catalogCache.set(target, next);
      if (current === request.current) setCatalog(next);
    } catch (cause) { if (current === request.current) setError(message(cause)); }
    finally { if (current === request.current) setLoading(false); }
  }, [target]);
  useEffect(() => {
    setCatalog(catalogCache.get(target) ?? null);
    setQuizzes({});
    if (signIn.signedIn) void load();
    return () => { request.current += 1; };
  }, [load, signIn.signedIn, target]);

  const place = marketPlace(groupMarketTopics(catalog?.topics ?? []), locale, path, url.searchParams.get("round"));
  const { step, contest, level, rounds, round } = place;
  const topics = step === "quizzes" ? round?.topics ?? [] : [];
  const topicKey = topics.map((topic) => `${topic.id}:${topic.access}`).join("|");
  useEffect(() => {
    if (!signIn.signedIn || quizId) return;
    let active = true;
    // Each topic loads on its own, so one that fails never hides the others.
    for (const topic of topics) void window.getgo.getMarketQuizzes(target, topic.id, topic.access).then((next) => {
      quizCache.set(quizKey(target, topic), next);
      if (active) setQuizzes((all) => ({ ...all, [topic.id]: next }));
    }, (cause) => { if (active) setError(message(cause)); });
    return () => { active = false; };
    // `catalog` changes on Refresh, which reads the open round's quizzes again too.
  }, [target, topicKey, catalog, signIn.signedIn, quizId]); // eslint-disable-line react-hooks/exhaustive-deps
  const quizzesOf = (topic: MarketTopic) => quizzes[topic.id] ?? quizCache.get(quizKey(target, topic));

  const at = (segments: string[], query: Record<string, string> = {}) =>
    `${root}${segments.map((segment) => `/${encodeURIComponent(segment)}`).join("")}?${new URLSearchParams({ tab: "market", ...query })}`;
  const contestName = contest && (contest.id === otherContest ? copy.otherTopics : contest.name);
  const crumbLabels: Record<string, string> = {
    ...(contest && path[0] ? { [`${root}/${path[0]}`]: contestName! } : {}),
    ...(level && path[1] ? { [`${root}/${path[0]}/${path[1]}`]: levelLabel(level, copy) } : {}),
  };

  if (quizId && topicId && catalog && signIn.signedIn) {
    const known = catalog.topics.find((topic) => topic.id === topicId);
    const quiz = known && quizzesOf(known)?.find((item) => item.id === quizId);
    return <ContentV3QuizPreview locale={locale} target={target} projectId={catalog.projectId} quizId={quizId} tabs={tabs} crumbLabels={crumbLabels}
      knownTitle={quiz && marketText(quiz.title, locale)} hiding={false} onHiddenChange={() => undefined}
      load={(environment, id) => window.getgo.previewMarketQuiz(environment, topicId, id)} />;
  }

  const shown = step === "quizzes" ? topics : contest?.topics ?? catalog?.topics ?? [];
  // A place in the route that this environment does not have: show the level above it, and say so.
  const missing = catalog && ((path[0] && !contest) || (path[1] && !level));
  return <>
    <ui.PageHeader title={!path.length ? title : (path[1] && level ? levelLabel(level, copy) : contestName) ?? path.at(-1)} crumbLabels={crumbLabels}
      actions={signIn.signedInAs === null ? <NotSignedInStatus locale={locale} />
        : <ui.Button icon={<RefreshCw />} loading={loading} disabled={!signIn.signedIn} onClick={() => void load()}>{copy.refresh}</ui.Button>} />
    {tabs}
    <EnvironmentSignInBanner locale={locale} target={target} signIn={signIn} projectId={projectId} />
    {error && <ui.ErrorFrame message={error} />}
    {missing && <ui.Banner tone="info">{copy.notPublished}</ui.Banner>}
    {signIn.signedInAs !== null && !catalog && !error && cardSkeletons(8)}
    {signIn.signedIn && catalog && <>
      <MarketSummary locale={locale} topics={shown} />
      {step === "contest" && (catalog.topics.length ? <ui.ChoiceCardGrid ariaLabel={copy.contests}>
        {groupMarketTopics(catalog.topics).map((item) => {
          const name = item.id === otherContest ? copy.otherTopics : item.name;
          return <ui.ChoiceCard key={item.id} surface={item.logo ? "logo" : "default"} ariaLabel={name} onClick={() => onNavigate(at([item.id]))}>
            {item.logo ? <img className="market-contest-logo" src={item.logo} alt="" /> : <><BookOpen size={30} aria-hidden="true" /><strong>{name}</strong></>}
          </ui.ChoiceCard>;
        })}
      </ui.ChoiceCardGrid> : <ui.EmptyState title={copy.empty} />)}
      {step === "grade" && contest && <ui.ChoiceCardGrid ariaLabel={copy.grades}>
        {place.levels.map((item) => <ui.ChoiceCard key={item.id} onClick={() => onNavigate(at([contest.id, item.id]))}>
          <strong>{levelLabel(item, copy)}</strong>
          {item.name && item.grades.length > 0 && <span>{gradesLabel(item.grades, copy)}</span>}
        </ui.ChoiceCard>)}
      </ui.ChoiceCardGrid>}
      {step === "quizzes" && <MarketRoundsAndQuizzes locale={locale} rounds={rounds} round={round} quizzesOf={quizzesOf} failed={Boolean(error)}
        onRound={(id) => onNavigate(at(path, { round: id }))}
        onQuiz={(topic, quiz) => onNavigate(at(path, { ...(round ? { round: round.id } : {}), topic: topic.id, quiz: quiz.id }))} />}
    </>}
  </>;
}
