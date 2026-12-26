import { useEffect, useState } from "react";
import type { AppSettings } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { QuizPreviewLoading, QuizPreviewQuestions } from "../../v2/components/ContentV3QuizPreview";
import { chosenMarketPlace, marketText, nextMarketContest, otherContest, reviewedContests, topicsUnderOtherContests, type LocalMarketCatalog, type LocalQuizPreview } from "../domain/market-catalog";
import { marketFolder, marketRoute } from "../domain/market-routes";
import { lastMarketContest, rememberMarketContest } from "../domain/last-market-contest";
import { cardSkeletons, gradesLabel, levelLabel, MarketRoundsAndQuizzes, MarketSummary, type MarketCopy } from "./MarketBrowser";

type Locale = AppSettings["locale"];
const copyOf = (locale: Locale): MarketCopy => (locale === "vi" ? vi : en).marketPreview;
const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

/** The last scan, shown at once on coming back while the files are read again. */
let lastCatalog: LocalMarketCatalog | null = null;

/**
 * A contest as students would find it once published, from the local quiz files and only the fully reviewed quizzes.
 * The header chooses the contest, grade and round: /v2/topics/market/<contest>?grade=&round=[&quiz=].
 */
export function LocalMarketPage({ locale, route, onNavigate }: { locale: Locale; route: string; onNavigate(route: string): void }) {
  const copy = copyOf(locale);
  const folder = marketFolder(route);
  const params = new URL(route, "app://getgo").searchParams;
  const quizId = params.get("quiz");
  const [catalog, setCatalog] = useState(lastCatalog);
  const [error, setError] = useState<string | null>(null);
  // Only a contest with reviewed quizzes is remembered, so the sidebar link never opens an empty preview.
  useEffect(() => {
    const next = catalog && nextMarketContest(catalog, folder, lastMarketContest());
    if (next) rememberMarketContest(next);
  }, [catalog, folder]);
  useEffect(() => {
    let active = true;
    // Read again when the window regains focus: quizzes are reviewed elsewhere in Tools and by jobs.
    const load = () => void window.getgo.getLocalMarket().then((next) => {
      lastCatalog = next;
      if (active) { setCatalog(next); setError(null); }
    }, (cause) => { if (active) setError(message(cause)); });
    load();
    window.addEventListener("focus", load);
    return () => { active = false; window.removeEventListener("focus", load); };
  }, []);

  if (quizId) return <section className="v2-job-page"><LocalQuiz key={quizId} locale={locale} quizId={quizId}
    knownTitle={Object.values(catalog?.quizzes ?? {}).flat().find((quiz) => quiz.id === quizId)?.title} /></section>;

  const contest = catalog?.contests.find((item) => item.folder === folder);
  const { levels, level, rounds, round } = chosenMarketPlace({ id: folder.toLowerCase(), name: folder, topics: contest?.topics ?? [] }, locale, params.get("grade"), params.get("round"));
  const folders = catalog ? reviewedContests(catalog).map((item) => item.folder) : [];
  const go = (query: Parameters<typeof marketRoute>[1]) => onNavigate(marketRoute(folder, { grade: level?.id, round: round?.id, ...query }));
  const elsewhere = topicsUnderOtherContests(folder, round?.topics ?? []);
  return <section className="v2-job-page">
    <ui.PageHeader title={folder} actions={!catalog
      ? <ui.ControlGroup><ui.Skeleton shape="control" width="8em" /><ui.Skeleton shape="control" width="11em" /><ui.Skeleton shape="control" width="9em" /></ui.ControlGroup>
      : <ui.ControlGroup>
        <ui.Select ariaLabel={copy.contest} title={copy.contest} placeholder={copy.contest} disabled={!folders.length} value={folder} options={folders.map((item) => ({ value: item, label: item }))}
          onValueChange={(next) => onNavigate(marketRoute(next))} />
        <ui.Select ariaLabel={copy.gradeChoice} title={copy.gradeChoice} placeholder={copy.gradeChoice} disabled={!levels.length} value={level?.id}
          options={levels.map((item) => ({ value: item.id, label: item.name && item.grades.length ? `${item.name} (${gradesLabel(item.grades, copy)})` : levelLabel(item, copy) }))}
          onValueChange={(grade) => go({ grade })} />
        <ui.Select ariaLabel={copy.round} title={copy.round} placeholder={copy.round} disabled={!rounds.length} value={round?.id}
          options={rounds.map((item) => ({ value: item.id, label: item.name || copy.unclassifiedRound }))} onValueChange={(next) => go({ round: next })} />
      </ui.ControlGroup>} />
    <ui.Banner tone="info">{copy.localBanner}</ui.Banner>
    {error && <ui.ErrorFrame message={error} />}
    {!catalog && !error && cardSkeletons(6, "22em")}
    {catalog && !level && <ui.EmptyState title={copy.localNoReviewed}
      description={copy.localReviewedOf.replace("{total}", String(contest?.quizCount ?? 0)).replace("{contest}", folder)} />}
    {catalog && level && <>
      {contest!.missingImages > 0 && <ui.Banner tone="warning">{copy.localMissingImages.replace("{count}", String(contest!.missingImages))}</ui.Banner>}
      {elsewhere.map((group) => <ui.Banner key={group.id} tone="warning">{copy.localElsewhere.replace("{topics}", group.topics.map((topic) => `“${marketText(topic.title, locale)}”`).join(", "))
        .replace("{contest}", group.id === otherContest ? copy.otherTopics : group.name).replace("{folder}", folder)}</ui.Banner>)}
      <MarketSummary locale={locale} topics={round?.topics ?? []} showPublished={false} />
      <MarketRoundsAndQuizzes locale={locale} rounds={rounds} round={round} quizzesOf={(topic) => catalog.quizzes[topic.id] ?? []}
        onRound={(next) => go({ round: next })} onQuiz={(_topic, quiz) => go({ quiz: quiz.id })} />
    </>}
  </section>;
}

/** A local quiz's questions, built as publishing would build them. */
function LocalQuiz({ locale, quizId, knownTitle }: { locale: Locale; quizId: string; knownTitle?: Parameters<typeof marketText>[0] }) {
  const copy = copyOf(locale);
  const [preview, setPreview] = useState<LocalQuizPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    window.getgo.previewLocalMarketQuiz(quizId).then((next) => { if (active) setPreview(next); }, (cause) => { if (active) setError(message(cause)); });
    return () => { active = false; };
  }, [quizId]);
  return <>
    <ui.PageHeader title={preview?.title ?? (marketText(knownTitle, locale) || quizId)} />
    {error && <ui.ErrorFrame message={error} />}
    {!preview && !error && <QuizPreviewLoading label={copy.localLoading} />}
    {preview && <>
      <ui.Banner tone="info">{copy.localQuizBanner.replace("{count}", String(preview.questions.length))}</ui.Banner>
      <QuizPreviewQuestions preview={preview} locale={locale} />
    </>}
  </>;
}
