import assert from "node:assert/strict";
import test from "node:test";
import { contestCellFromRoute, contestRoute } from "../src/features/topics/domain/contest-routes.js";

test("a contest's route names its open cell and the item chosen there, and reads back", () => {
  const route = contestRoute("TIMO", { year: 2019, round: "Pre-NE", grade: "grade-5", item: "quiz:timo-5/timo-2019" });
  assert.equal(route, "/v2/topics/contests/TIMO?year=2019&round=Pre-NE&grade=grade-5&item=quiz%3Atimo-5%2Ftimo-2019");
  assert.deepEqual(contestCellFromRoute(route), { year: 2019, round: "Pre-NE", grade: "grade-5", item: "quiz:timo-5/timo-2019", key: "Pre-NE|grade-5|2019" });
  assert.equal(contestRoute("IKMC", { year: 2016, round: "", grade: "ecolier" }), "/v2/topics/contests/IKMC?year=2016&grade=ecolier");
  assert.equal(contestCellFromRoute("/v2/topics/contests/IKMC?year=2016&grade=ecolier")?.key, "|ecolier|2016");
  assert.equal(contestCellFromRoute("/v2/topics/contests/IKMC"), null);
});
