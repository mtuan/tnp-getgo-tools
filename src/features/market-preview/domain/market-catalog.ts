import type { ContentV3QuizPreview } from "../../content-v3-deploy/domain/content-v3-deploy.js";
import type { EnvironmentTarget } from "../../../shared/domain/environments.js";

export type MarketAccess = "free" | "subscription" | "paid";
export type MarketText = string | { en?: string; vi?: string };

/** One published topic, as students get it: the marketplace listing joined with its published content topic. */
export interface MarketTopic {
  id: string;
  contestId: string | null;
  contentType: string;
  title: MarketText;
  access: MarketAccess;
  quizCount: number;
  rounds: Array<{ id: string; title: MarketText }>;
  gradeGroups: Array<{ title: MarketText; grades: number[] }>;
  publishedAt: string | null;
}

export interface MarketQuiz { id: string; title: MarketText; year: string; access: MarketAccess }

export interface MarketCatalog { projectId: string; topics: MarketTopic[] }

/** A contest folder of content-v3, with the topics that have fully reviewed quizzes. */
export interface LocalMarketContest {
  folder: string;
  topics: MarketTopic[];
  /** Every quiz of the contest, reviewed or not. */
  quizCount: number;
  /** Fully reviewed quizzes that Sync leaves out until their missing images are added. */
  missingImages: number;
}

export interface LocalMarketCatalog { contests: LocalMarketContest[]; quizzes: Record<string, MarketQuiz[]> }

/** The contests with at least one fully reviewed quiz: the only ones students would find. */
export const reviewedContests = (catalog: LocalMarketCatalog): LocalMarketContest[] => catalog.contests.filter((contest) => contest.topics.length > 0);

/** The contest the sidebar link opens next: the one shown, else the last one, else the one with the most reviewed quizzes. */
export function nextMarketContest(catalog: LocalMarketCatalog, shown: string, last: string): string | null {
  const contests = reviewedContests(catalog);
  const reviewed = (contest: LocalMarketContest) => contest.topics.reduce((count, topic) => count + topic.quizCount, 0);
  const most = [...contests].sort((a, b) => reviewed(b) - reviewed(a))[0];
  return [shown, last].find((folder) => contests.some((contest) => contest.folder === folder)) ?? most?.folder ?? null;
}

export type LocalQuizPreview = Pick<ContentV3QuizPreview, "title" | "questions" | "images" | "sharedCode" | "supportedLanguages">;

export interface MarketPreviewDesktopApi {
  /** The contests as students would find them once published, from the local quiz files only. */
  getLocalMarket(): Promise<LocalMarketCatalog>;
  /** A local quiz as publishing would build it. */
  previewLocalMarketQuiz(quizId: string): Promise<LocalQuizPreview>;
  /** The topics students see on the environment, read from its Firebase. Never writes. */
  getMarketCatalog(target: EnvironmentTarget): Promise<MarketCatalog>;
  /** A listed topic's visible quizzes, read from the environment's Firebase. Never writes. */
  getMarketQuizzes(target: EnvironmentTarget, topicId: string, topicAccess: MarketAccess): Promise<MarketQuiz[]>;
  /** One published quiz with its questions and images, whether or not this repository tracks its sync. */
  previewMarketQuiz(target: EnvironmentTarget, topicId: string, quizId: string): Promise<ContentV3QuizPreview>;
}

/*
 * The rest mirrors GetGo Web's phone Learning flow (tnp-getgo-web src/apps/getgo/domain/learningCatalog.ts,
 * marketplace-state.ts and contentAccess.ts). When a rule changes there, change it here too.
 */

type JsonRecord = Record<string, unknown>;
const record = (value: unknown): JsonRecord | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : undefined;

export function marketText(value: unknown, locale: "en" | "vi"): string {
  if (typeof value === "string") return value;
  const text = record(value);
  if (!text) return "";
  const preferred = text[locale];
  return typeof preferred === "string" && preferred ? preferred : typeof text.en === "string" ? text.en : typeof text.vi === "string" ? text.vi : "";
}

/** Whether students see a marketplace entry: listed or featured, with the older boolean flags as fallback. */
export function isMarketVisible(value: unknown): boolean {
  const entry = record(value);
  const state = entry?.state;
  if (state === "listed" || state === "featured") return true;
  if (state === "removed" || state === "hidden" || state === "unlisted") return false;
  return entry?.featured === true || entry?.listed === true;
}

export const isMarketAccess = (value: unknown): value is MarketAccess => value === "free" || value === "subscription" || value === "paid";

export function marketAccess(value: unknown, inherited: MarketAccess = "free"): MarketAccess {
  const entry = record(value);
  if (isMarketAccess(entry?.access)) return entry.access;
  const type = record(entry?.pricing)?.type;
  return isMarketAccess(type) ? type : inherited;
}

/** A quiz's own marketplace info decides; its generated access field counts only when it has none. */
export function marketQuizAccess(quiz: JsonRecord, inherited: MarketAccess): MarketAccess {
  if (record(quiz.marketplace)) return marketAccess(quiz.marketplace, inherited);
  return isMarketAccess(quiz.access) ? quiz.access : inherited;
}

/** Contests in the app's order, with their logo in the renderer's icons/contests folder. */
export const marketContests = [
  { id: "timo", name: "TIMO", file: "timo.png" },
  { id: "ikmc", name: "IKMC", file: "ikmc.png" },
  { id: "itmc", name: "ITMC", file: "itmc.png" },
  { id: "hkimo", name: "HKIMO", file: "hkimo.png" },
  { id: "fmo", name: "FMO", file: "fmo.png" },
  { id: "seamo", name: "SEAMO", file: "seamo.png" },
  { id: "amc8", name: "AMC8", file: "amc8.jpg" },
  { id: "bebras", name: "Bebras", file: "bebras.jpg" },
  { id: "imc", name: "IMC", file: "imc.png" },
  { id: "amc", name: "AMC", file: "amc.png" },
] as const;

export const otherContest = "other-topics";
const unclassifiedRound = "unclassified";
const ungradedLevel = "ungraded";

export interface MarketContestGroup { id: string; name: string; logo?: string; topics: MarketTopic[] }

export function marketContestId(topic: Pick<MarketTopic, "id" | "contestId" | "contentType">): string {
  if (topic.contestId?.trim()) return topic.contestId.trim().toLowerCase();
  if (topic.contentType === "kid-learning" || topic.contentType === "alphabet-learning") return otherContest;
  const id = topic.id.toLowerCase();
  return marketContests.find((contest) => id === contest.id || id.startsWith(`${contest.id}-`) || id.startsWith(`${contest.id}_`))?.id ?? otherContest;
}

export function groupMarketTopics(topics: MarketTopic[]): MarketContestGroup[] {
  const groups = new Map<string, MarketContestGroup>();
  for (const topic of topics) {
    const id = marketContestId(topic);
    const known = marketContests.find((contest) => contest.id === id);
    const group = groups.get(id) ?? {
      id, name: known?.name ?? (id === otherContest ? "" : id.replace(/[_-]+/g, " ").toUpperCase()),
      ...(known ? { logo: `./icons/contests/${known.file}` } : {}), topics: [],
    };
    group.topics.push(topic);
    groups.set(id, group);
  }
  const order = (id: string) => {
    const index = marketContests.findIndex((contest) => contest.id === id);
    return index < 0 ? marketContests.length : index;
  };
  return [...groups.values()].sort((a, b) => order(a.id) - order(b.id) || a.name.localeCompare(b.name));
}

export interface MarketLevel {
  id: string;
  /** The contest's own name (such as Ecolier); empty when it only repeats the school grade. */
  name: string;
  grades: string[];
}

function canonicalGrade(value: string): string {
  const normalized = value.trim().toLocaleLowerCase();
  if (normalized === "preschool" || normalized === "kindergarten") return "0";
  return normalized.match(/^(?:grade[_\s-]*)?(\d+)$/)?.[1] ?? normalized;
}

/** "3-4" for consecutive grades, otherwise "3, 5". */
export function gradeRange(grades: string[]): string {
  const consecutive = grades.length > 1 && grades.every((grade, index) => !index || Number(grade) === Number(grades[index - 1]) + 1);
  return consecutive ? `${grades[0]}-${grades[grades.length - 1]}` : grades.join(", ");
}

export function topicLevels(topic: MarketTopic, locale: "en" | "vi"): MarketLevel[] {
  const levels = topic.gradeGroups.flatMap((group): MarketLevel[] => {
    const name = marketText(group.title, locale).trim();
    const named = canonicalGrade(name.replace(/^(?:lớp|grades?)\s+/iu, ""));
    const grades = [...new Set(group.grades.map(String).map(canonicalGrade))].sort((a, b) => Number(a) - Number(b));
    if (!grades.length) return /^\d+$/.test(named) ? [{ id: named, name: "", grades: [named] }] : named ? [{ id: named, name, grades: [] }] : [];
    // Preschool has several names ("Mầm non", "Kindergarten") for the same single grade.
    const repeatsGrade = named === grades.join("-") || named === gradeRange(grades) || grades.join() === "0";
    return [{ id: grades.join("-"), name: repeatsGrade ? "" : name, grades }];
  });
  return levels.length ? levels : [{ id: ungradedLevel, name: "", grades: [] }];
}

export function marketLevels(topics: MarketTopic[], locale: "en" | "vi"): MarketLevel[] {
  const levels = new Map<string, MarketLevel>();
  for (const level of topics.flatMap((topic) => topicLevels(topic, locale))) {
    const known = levels.get(level.id);
    if (!known || (!known.name && level.name)) levels.set(level.id, level);
  }
  const order = (level: MarketLevel) => Number(level.grades[0] ?? Infinity);
  return [...levels.values()].sort((a, b) => order(a) === order(b) ? a.grades.length - b.grades.length || a.id.localeCompare(b.id) : order(a) - order(b));
}

export interface MarketRound {
  id: string;
  /** Empty for topics without a round. */
  name: string;
  quizCount: number;
  topics: MarketTopic[];
  /** The access its topics share, or null when they differ (each topic then shows its own). */
  access: MarketAccess | null;
}

export function sharedMarketAccess(topics: MarketTopic[]): MarketAccess | null {
  const access = new Set(topics.map((topic) => topic.access));
  return access.size === 1 ? [...access][0] : null;
}

export function marketRounds(topics: MarketTopic[], locale: "en" | "vi"): MarketRound[] {
  const rounds = new Map<string, MarketRound>();
  for (const topic of topics) {
    const configured = topic.rounds.filter((round) => round.id.trim());
    const own = configured.length ? configured : [{ id: unclassifiedRound, title: "" }];
    for (const { id: rawId, title } of own) {
      const id = rawId.trim().toLowerCase();
      const round = rounds.get(id) ?? {
        id, name: id === unclassifiedRound ? "" : marketText(title, locale).trim() || rawId, quizCount: 0, topics: [], access: null,
      };
      if (!round.topics.includes(topic)) { round.topics.push(topic); round.quizCount += topic.quizCount; }
      rounds.set(id, round);
    }
  }
  const priority: Record<string, number> = { pr: 0, r1: 0, seamo: 0, hr: 1, seamox: 1, fr: 2 };
  return [...rounds.values()].map((round) => ({ ...round, access: sharedMarketAccess(round.topics) }))
    .sort((a, b) => (priority[a.id] ?? 10) - (priority[b.id] ?? 10) || a.name.localeCompare(b.name));
}

export const hasNamedRounds = (rounds: MarketRound[]) => rounds.some((round) => round.id !== unclassifiedRound);

/** "Vòng quốc gia" is "Quốc gia" on small cards. A name that is only a number, such as "Vòng 1", stays whole. */
export function shortRoundName(name: string): string {
  const full = name.trim();
  const short = full.replace(/^vòng\s+/iu, "").replace(/\s+round$/iu, "");
  return !short || /^\d+$/.test(short) ? full : short[0].toLocaleUpperCase() + short.slice(1);
}

/** For topics listed together, the parts of "TIMO - Vòng loại - Lớp 3" that tell them apart. */
export function distinctTopicTitles(titles: string[]): string[] {
  const parts = titles.map((title) => title.split(/\s+[-–·]\s+/u));
  return titles.map((title, index) => parts[index].filter((part) => !parts.every((other) => other.includes(part))).join(" - ") || title);
}

export interface MarketPlace {
  step: "contest" | "grade" | "quizzes";
  contest?: MarketContestGroup;
  levels: MarketLevel[];
  level?: MarketLevel;
  rounds: MarketRound[];
  round?: MarketRound;
}

/** Where a route is in contest → grade → rounds and quizzes. A contest with one grade needs no grade step. */
export function marketPlace(contests: MarketContestGroup[], locale: "en" | "vi", path: string[], roundId: string | null): MarketPlace {
  const contest = contests.find((item) => item.id === path[0]?.toLowerCase());
  const levels = marketLevels(contest?.topics ?? [], locale);
  const level = levels.find((item) => item.id === path[1]) ?? (levels.length === 1 && !path[1] ? levels[0] : undefined);
  const rounds = level ? marketRounds((contest?.topics ?? []).filter((topic) => topicLevels(topic, locale).some((item) => item.id === level.id)), locale) : [];
  return {
    step: !contest ? "contest" : !level ? "grade" : "quizzes",
    contest, levels, level, rounds, round: rounds.find((item) => item.id === roundId?.toLowerCase()) ?? rounds[0],
  };
}

/** A contest's place for its dropdowns: the first grade and round until others are chosen. */
export function chosenMarketPlace(contest: MarketContestGroup, locale: "en" | "vi", levelId: string | null, roundId: string | null): MarketPlace {
  const levels = marketLevels(contest.topics, locale);
  const level = levels.find((item) => item.id === levelId) ?? levels[0];
  return marketPlace([contest], locale, level ? [contest.id, level.id] : [contest.id], roundId);
}

/** Topics the app shows under another contest than their folder's: that contest, with those topics. */
export const topicsUnderOtherContests = (folder: string, topics: MarketTopic[]): MarketContestGroup[] =>
  groupMarketTopics(topics).filter((group) => group.id !== folder.toLowerCase());

/** The newest publish time among topics. */
export const lastPublished = (topics: MarketTopic[]): string | null =>
  topics.reduce<string | null>((latest, { publishedAt }) => publishedAt && (!latest || Date.parse(publishedAt) > Date.parse(latest)) ? publishedAt : latest, null);
