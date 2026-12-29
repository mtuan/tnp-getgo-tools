import assert from "node:assert/strict";
import test from "node:test";
import { chosenMarketPlace, groupMarketTopics, isMarketVisible, lastPublished, marketPlace, marketQuizAccess, nextMarketContest, reviewedContests, shortRoundName, topicsUnderOtherContests, type MarketTopic } from "../src/features/market-preview/domain/market-catalog";
import { readMarketQuizzes, readMarketTopics, readMarketV3 } from "../src/features/market-preview/main/market-preview-service";
import { firestoreFields } from "../src/features/content-v3-deploy/main/v3-remote-catalog";
import { localMarket } from "../src/features/market-preview/main/local-market-service";
import { marketFolder, marketRedirect, marketRoute } from "../src/features/market-preview/domain/market-routes";
import { lastMarketContest, rememberMarketContest } from "../src/features/market-preview/domain/last-market-contest";
import { v2RouteTrail } from "../src/shared/domain/v2-route-breadcrumbs";

const topic = (id: string, grades: number[], round: string, extra: Partial<MarketTopic> = {}): MarketTopic => ({
  id, contestId: null, contentType: "", title: id, access: "free", quizCount: 2, publishedAt: null,
  rounds: round ? [{ id: round, title: { vi: `Vòng ${round}` } }] : [], gradeGroups: grades.length ? [{ title: `Lớp ${grades.join("-")}`, grades }] : [], ...extra,
});

/** A Firestore stand-in: collections of plain documents, one document per page. */
const firestore = (collections: Record<string, Record<string, Record<string, unknown>>>) => async (path: string) => {
  const url = new URL(path, "http://firestore");
  const documents = Object.entries(collections[url.pathname] ?? {});
  const index = Number(url.searchParams.get("pageToken") ?? 0);
  return Response.json({
    documents: documents.slice(index, index + 1).map(([id, value]) => ({ name: `x/${id}`, fields: firestoreFields(value) })),
    ...(index + 1 < documents.length ? { nextPageToken: String(index + 1) } : {}),
  });
};

test("goes from contests to grades to rounds, in the app's order", () => {
  const contests = groupMarketTopics([topic("ikmc-main", [3, 4], "main", { gradeGroups: [{ title: "Ecolier", grades: [3, 4] }] }),
    topic("timo-fr-3", [3], "fr", { access: "subscription" }), topic("timo-hr-3", [3], "hr"), topic("timo-hr-5", [5], "hr")]);
  const at = (path: string[], round: string | null = null) => marketPlace(contests, "vi", path, round);
  assert.deepEqual(contests.map((item) => item.id), ["timo", "ikmc"]);
  assert.deepEqual([at([]).step, at(["unknown"]).step, at(["timo"]).step, at(["timo", "3"]).step], ["contest", "contest", "grade", "quizzes"]);
  assert.equal(at(["ikmc"]).step, "quizzes", "one grade needs no choice");
  assert.equal(at(["ikmc"]).level?.name, "Ecolier");
  assert.deepEqual(at(["timo", "3"]).rounds.map((round) => [round.id, round.quizCount, round.access]), [["hr", 2, "free"], ["fr", 2, "subscription"]]);
  assert.deepEqual([at(["timo", "3"]).round?.id, at(["timo", "3"], "fr").round?.id], ["hr", "fr"]);
  assert.deepEqual([shortRoundName("Vòng quốc gia"), shortRoundName("Vòng 1")], ["Quốc gia", "Vòng 1"]);
});

test("reads every page, leaving out hidden, experimental and unpublished topics", async () => {
  const topics = await readMarketTopics(firestore({
    "/getgo-marketplace-topics": {
      "timo-3": { state: "listed", title: "B", pricing: { type: "subscription" }, publishedAt: "2026-12-15T00:00:00.000Z" },
      featured: { state: "featured", title: "Z" }, hidden: { state: "hidden", listed: true }, trial: { state: "listed", experimental: true }, gone: { state: "listed" },
    },
    "/getgo-content-v2/catalog/topics": {
      "timo-3": { title: { vi: "TIMO cũ" }, grades: [3], quizIds: ["a", "b"], rounds: [{ id: "hr", title: { vi: "Vòng loại" } }], publishedAt: "2026-10-01T00:00:00.000Z" },
      featured: {}, hidden: {}, trial: {},
    },
  }));
  assert.deepEqual(topics.map((item) => item.id), ["featured", "timo-3"]);
  assert.deepEqual([topics[1].access, topics[1].quizCount, topics[1].title], ["subscription", 2, { vi: "TIMO cũ" }]);
  assert.equal(lastPublished(topics), "2026-12-15T00:00:00.000Z");
});

test("a quiz's own access wins over its topic's", async () => {
  const quizzes = await readMarketQuizzes(firestore({ "/getgo-marketplace-topics/timo-3/quizzes": {
    q2: { title: "Đề 2", marketplace: { state: "listed" }, access: "free" }, q1: { title: "Đề 1", marketplace: { state: "listed", pricing: { type: "free" } } },
    q3: { title: "Đề 3", marketplace: { state: "unlisted" } },
  } }), "timo-3", "subscription");
  assert.deepEqual(quizzes.map((quiz) => [quiz.id, quiz.access]), [["q1", "free"], ["q2", "subscription"]]);
  assert.equal(marketQuizAccess({ access: "paid" }, "free"), "paid");
  assert.equal(isMarketVisible(undefined), false);
});

test("a contest V3 has comes from V3 alone, any other from the older catalog", async () => {
  const entry = (folderId: string, title: string, extra = {}) => ({ folderId, hidden: false, contentPath: "x.json", questionCount: 15, fields: { title, year: "2020" }, ...extra });
  const v3Topic = (type: string, extra = {}) => ({ parentId: "seamo", hidden: false, fields: { contestId: "seamo", title: "New", grades: [3], marketplace: { state: "unlisted", experimental: true, pricing: { type } } }, ...extra });
  const read = firestore({
    "/getgo-marketplace-topics": { "seamo-old": { state: "listed" }, timo: { state: "listed" }, "seamo-b": { ratingCount: 1 } },
    "/getgo-content-v2/catalog/topics": { "seamo-old": { quizIds: ["o"] }, timo: { contestId: "timo", quizIds: ["t"] } },
    "/getgo-marketplace-topics/seamo-b/quizzes": { q1: { title: "Old", marketplace: { state: "hidden", pricing: { type: "paid" } } }, gone: { title: "Gone", marketplace: { state: "listed" } } },
    "/getgo-content-v3/catalog/folders": {
      seamo: { parentId: null, hidden: false, fields: {} }, "seamo-b": v3Topic("free"), "seamo-lock": v3Topic("subscription"), "seamo-paid": v3Topic("paid"),
      "seamo-empty": v3Topic("free"), "seamo-hidden": v3Topic("free", { hidden: true }),
    },
    "/getgo-content-v3/catalog/quizzes": { q1: entry("seamo-b", "New 1"), q2: entry("seamo-b", "New 2"), q3: entry("seamo-b", "No", { hidden: true }), l: entry("seamo-lock", "L"), p: entry("seamo-paid", "P"), h: entry("seamo-hidden", "H") },
  });
  const v3 = await readMarketV3(read);
  assert.deepEqual((await readMarketTopics(read, v3)).map((item) => [item.id, item.access, item.quizCount]), [["seamo-b", "free", 2], ["seamo-lock", "subscription", 1], ["timo", "free", 1]]);
  assert.deepEqual((await readMarketQuizzes(read, "seamo-b", "free", v3)).map((quiz) => [quiz.id, quiz.title, quiz.access]), [["q1", "New 1", "free"], ["q2", "New 2", "free"]]);
  assert.equal((await readMarketV3(async () => new Response("", { status: 403 }))).folders.size, 0, "no V3 where students cannot read it");
  await assert.rejects(readMarketV3(async () => new Response("", { status: 500 })));
});

test("a published quiz's preview is a crumb below its contest and grade", () => {
  const labels = { development: "", content: "", firebase: "Firebase", system: "", topics: "", quizzes: "", sourcePdfs: "", sourceSites: "", contests: "", jobs: "", configurations: "", environments: { development: "Dev", staging: "", production: "" } };
  const trail = v2RouteTrail("/v2/environments/development/timo/3?tab=market&round=hr&topic=timo-3&quiz=q1", "", labels);
  assert.deepEqual(trail.map((item) => item.label), ["Firebase", "Dev", "timo", "3", "q1"]);
  assert.equal(trail[2].route, "/v2/environments/development/timo?tab=market");
});

test("the local preview has only fully reviewed quizzes, and every contest folder", () => {
  const folder = (path: string, fields: Record<string, unknown>) => ({ id: path.split("/").at(-1)!, parentId: null, path, title: path, document: { fields }, deployHash: "" });
  const quiz = (id: string, folderId: string, questionCount: number, reviewedCount: number, missingAssets: string[] = []) => ({
    id, folderId, path: id, directory: id, title: id, questionCount, reviewedCount, contentBytes: 0, contentHash: "", missingAssets, deployHash: "", document: { fields: { title: id, year: "2022" } } });
  const grades = (values: number[]) => values.map((value) => ({ title: `Lớp ${value}`, grades: [value] }));
  const market = localMarket({ problems: [], folders: [
    folder("IKLC/Main/iklc-one", { contestId: "ikmc", title: "IKLC 1", gradeGroups: grades([1]), rounds: [{ id: "main", title: "Vòng chính" }], marketplace: { listed: false, experimental: true, pricing: { type: "subscription" } } }),
    folder("IKLC/Main/iklc-two", { title: "IKLC 2", gradeGroups: grades([2]) }), folder("AMC/amc-3", { title: "AMC 3" }),
  ], quizzes: [quiz("b", "iklc-one", 2, 2), quiz("a", "iklc-one", 1, 1, ["x.png"]), quiz("half", "iklc-one", 2, 1), quiz("empty", "iklc-two", 0, 0), quiz("amc", "amc-3", 5, 4)] });
  assert.deepEqual(market.contests.map((item) => [item.folder, item.topics.map((topic) => topic.id), item.quizCount, item.missingImages]), [["AMC", [], 1, 0], ["IKLC", ["iklc-one"], 4, 1]]);
  assert.deepEqual(market.quizzes["iklc-one"].map((item) => [item.id, item.access]), [["a", "subscription"], ["b", "subscription"]]);
  assert.deepEqual(reviewedContests(market).map((item) => item.folder), ["IKLC"], "a contest without reviewed quizzes is not offered");
  assert.deepEqual([nextMarketContest(market, "AMC", "AMC"), nextMarketContest(market, "IKLC", "AMC"), nextMarketContest({ contests: [], quizzes: {} }, "AMC", "AMC")], ["IKLC", "IKLC", null]);
  const [amc, iklc] = market.contests.map((item) => chosenMarketPlace({ id: item.folder.toLowerCase(), name: item.folder, topics: item.topics }, "vi", "9", null));
  assert.deepEqual([amc.level, iklc.level?.id, iklc.round?.id, iklc.round?.quizCount], [undefined, "1", "main", 2]);
  assert.deepEqual(topicsUnderOtherContests("IKLC", iklc.round!.topics).map((group) => group.id), ["ikmc"]);
});

test("the Market preview page keeps its contest, grade, round and quiz in the route", () => {
  const route = marketRoute("MATHX-VN", { grade: "3-4", round: "main", quiz: "q1" });
  assert.equal(route, "/v2/topics/market/MATHX-VN?grade=3-4&round=main&quiz=q1");
  assert.equal(marketFolder(route), "MATHX-VN");
  const labels = { development: "", content: "Content", firebase: "", system: "", topics: "", quizzes: "", sourcePdfs: "", sourceSites: "", contests: "", market: "Market preview", jobs: "", configurations: "", environments: { development: "", staging: "", production: "" } };
  const trail = v2RouteTrail(route, "", labels);
  assert.deepEqual(trail.map((item) => item.label), ["Content", "Market preview", "MATHX-VN", "q1"]);
  assert.equal(trail[2].route, "/v2/topics/market/MATHX-VN");
});

test("the sidebar link opens the last contest previewed, and the former tab's links still work", () => {
  const saved = new Map<string, string>();
  const storage = { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => void saved.set(key, value) };
  assert.equal(lastMarketContest(storage), "IKMC");
  rememberMarketContest("IKLC", storage);
  assert.equal(marketRedirect("/v2/topics/market", () => lastMarketContest(storage)), "/v2/topics/market/IKLC");
  assert.equal(marketRedirect("/v2/topics/contests/ITMC?tab=market&grade=5"), "/v2/topics/market/ITMC?grade=5");
  assert.deepEqual(["/v2/topics/market/IKLC", "/v2/topics/contests/ITMC", "/v2/environments/development/IKMC?tab=market"].map((route) => marketRedirect(route)), [null, null, null]);
});
