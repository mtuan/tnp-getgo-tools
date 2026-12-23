import assert from "node:assert/strict";
import test from "node:test";
import { contestCellFromRoute, contestRoute, withContestCell } from "../src/features/topics/domain/contest-routes.js";

test("a contest's route names its open cell and the item chosen there, and reads back", () => {
  const route = contestRoute("TIMO", { year: 2019, round: "Pre-NE", grade: "grade-5", item: "quiz:timo-5/timo-2019" });
  assert.equal(route, "/v2/topics/contests/TIMO?year=2019&round=Pre-NE&grade=grade-5&item=quiz%3Atimo-5%2Ftimo-2019");
  assert.deepEqual(contestCellFromRoute(route), { year: 2019, round: "Pre-NE", grade: "grade-5", item: "quiz:timo-5/timo-2019", key: "Pre-NE|grade-5|2019" });
  assert.equal(contestRoute("IKMC", { year: 2016, round: "", grade: "ecolier" }), "/v2/topics/contests/IKMC?year=2016&grade=ecolier");
  assert.equal(contestCellFromRoute("/v2/topics/contests/IKMC?year=2016&grade=ecolier")?.key, "|ecolier|2016");
  assert.equal(contestCellFromRoute("/v2/topics/contests/IKMC"), null);
});

test("a cell's comparison is in its route: all the default items, or the ones chosen", () => {
  const all = withContestCell("/v2/topics/content-v3/IKMC?tab=coverage", { year: 2024, round: "", grade: "pre-ecolier", compare: [] });
  assert.equal(all, "/v2/topics/content-v3/IKMC?tab=coverage&year=2024&grade=pre-ecolier&compare=all");
  assert.deepEqual(contestCellFromRoute(all)?.compare, []);
  const some = withContestCell(all, { year: 2024, round: "", grade: "pre-ecolier", compare: ["quiz:a/b", "file:c"] });
  assert.deepEqual(contestCellFromRoute(some)?.compare, ["quiz:a/b", "file:c"]);
  assert.equal(contestCellFromRoute(withContestCell(some, { year: 2024, round: "", grade: "pre-ecolier" }))?.compare, undefined);
});
