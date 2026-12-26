import { Award, Crown, Flame, Gem, School } from "lucide-react";
import type { AppSettings } from "../../../shared/domain/models";
import { relativeTime } from "../../../shared/domain/relative-time";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { distinctTopicTitles, gradeRange, hasNamedRounds, lastPublished, marketText, shortRoundName, type MarketAccess, type MarketLevel, type MarketQuiz, type MarketRound, type MarketTopic } from "../domain/market-catalog";

/* The parts of the app's Learning page that the environments' Market tab and the contests' local preview share. */

type Locale = AppSettings["locale"];
export type MarketCopy = typeof en.marketPreview;

export function gradesLabel(grades: string[], copy: MarketCopy) {
  if (!grades.length) return copy.allGrades;
  const numbered = grades.filter((grade) => grade !== "0");
  return [...(grades.includes("0") ? [copy.preschool] : []), ...(numbered.length ? [copy.grade.replace("{grades}", gradeRange(numbered))] : [])].join(", ");
}
export const levelLabel = (level: MarketLevel, copy: MarketCopy) => level.name || gradesLabel(level.grades, copy);

/** The app's crown (subscription) or gem (bought on its own); free shows no mark. */
function AccessMark({ access, copy }: { access: MarketAccess | null; copy: MarketCopy }) {
  if (!access || access === "free") return null;
  const label = access === "paid" ? copy.accessPaid : copy.accessSubscription;
  return <span className={`market-access market-access-${access}`} role="img" aria-label={label} title={label}>
    {access === "paid" ? <Gem size={18} /> : <Crown size={18} fill="currentColor" />}
  </span>;
}

function RoundCards({ rounds, selected, copy, onSelect }: { rounds: MarketRound[]; selected?: MarketRound; copy: MarketCopy; onSelect(id: string): void }) {
  const oneRow = rounds.length === 1;
  return <ui.ChoiceCardGrid ariaLabel={copy.round} minWidth={oneRow ? "100%" : "9em"}>
    {rounds.map((round, index) => {
      const Icon = index === 0 ? School : index === rounds.length - 1 ? Award : Flame;
      const label = <span className="market-round-name">{(oneRow ? round.name : shortRoundName(round.name)) || copy.unclassifiedRound}</span>;
      return <ui.ChoiceCard key={round.id} align="start" selected={round.id === selected?.id} onClick={() => onSelect(round.id)}>
        <span className="market-round-top"><Icon size={oneRow ? 32 : 24} aria-hidden="true" />{oneRow && label}<AccessMark access={round.access} copy={copy} />
          <strong>{round.quizCount}</strong></span>
        {!oneRow && label}
      </ui.ChoiceCard>;
    })}
  </ui.ChoiceCardGrid>;
}

export const cardSkeletons = (count: number, minWidth?: string) => <ui.ChoiceCardGrid minWidth={minWidth} busy>
  {Array.from({ length: count }, (_, index) => <ui.Skeleton key={index} className="market-card-skeleton" width="100%" />)}
</ui.ChoiceCardGrid>;

/** How much a list holds, and when it was last published where that is known. */
export function MarketSummary({ locale, topics, showPublished = true }: { locale: Locale; topics: MarketTopic[]; showPublished?: boolean }) {
  const copy = (locale === "vi" ? vi : en).marketPreview;
  if (!topics.length) return null;
  const published = showPublished ? lastPublished(topics) : null;
  return <p className="market-summary">
    {copy.summary.replace("{topics}", String(topics.length)).replace("{quizzes}", String(topics.reduce((total, topic) => total + topic.quizCount, 0)))}
    {published && <span title={new Date(published).toLocaleString(locale)}> · {copy.lastPublished.replace("{time}", relativeTime(published, locale))}</span>}
  </p>;
}

/** A grade's round cards, then the quizzes of the chosen round, topic by topic. */
export function MarketRoundsAndQuizzes({ locale, rounds, round, quizzesOf, failed = false, onRound, onQuiz }: {
  locale: Locale; rounds: MarketRound[]; round?: MarketRound;
  /** A topic's quizzes, or undefined while they load. */
  quizzesOf(topic: MarketTopic): MarketQuiz[] | undefined;
  /** Loading failed, so nothing more is on its way. */
  failed?: boolean;
  onRound(id: string): void; onQuiz(topic: MarketTopic, quiz: MarketQuiz): void;
}) {
  const copy = (locale === "vi" ? vi : en).marketPreview;
  const topics = round?.topics ?? [];
  const showRounds = hasNamedRounds(rounds);
  const titles = distinctTopicTitles(topics.map((topic) => marketText(topic.title, locale)));
  return <>
    {showRounds && <RoundCards rounds={rounds} selected={round} copy={copy} onSelect={onRound} />}
    {topics.map((topic, index) => {
      const items = quizzesOf(topic);
      const showTitle = topics.length > 1 || !showRounds;
      return <section className="market-topic" key={topic.id}>
        {showTitle && <h2>{titles[index]}{!(showRounds && round?.access) && <AccessMark access={topic.access} copy={copy} />}</h2>}
        {!items ? !failed && cardSkeletons(Math.min(topic.quizCount || 2, 8), "22em")
          : !items.length ? <ui.EmptyState scope="section" title={copy.noQuizzes} />
            : <ui.ChoiceCardGrid minWidth="22em" ariaLabel={marketText(topic.title, locale)}>
              {items.map((quiz) => <ui.ChoiceCard key={quiz.id} align="start" onClick={() => onQuiz(topic, quiz)}>
                <span className="market-quiz-title"><strong>{marketText(quiz.title, locale)}</strong><AccessMark access={quiz.access} copy={copy} /></span>
                {quiz.year.trim() && <span>{quiz.year}</span>}
              </ui.ChoiceCard>)}
            </ui.ChoiceCardGrid>}
      </section>;
    })}
  </>;
}
