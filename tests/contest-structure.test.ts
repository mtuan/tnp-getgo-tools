import assert from "node:assert/strict";
import test from "node:test";
import { buildContestCoverage, type CoverageQuiz } from "../src/features/topics/domain/contest-coverage.js";
import { matchSourceCandidates, sourcePaperSlots, type SourceCandidateFile } from "../src/features/topics/domain/contest-source-candidates.js";
import { contestStructure, problemsOnly, type StructureNode } from "../src/features/topics/domain/contest-structure.js";

const file = (name: string, extra: Partial<SourceCandidateFile> = {}): SourceCandidateFile =>
  ({ siteId: "gmaths", siteName: "gmaths", url: `https://example.org/${name}`, path: `gmaths/undated/${name}`, folder: "gmaths", ...extra });

const names = { contest: "ITMC", levelTitle: (id: string) => id.replace("itmc-main-", ""), slugTitle: (slug: string) => slug, mainRound: "Main", noYear: "No year" };
const labels = (node: StructureNode): unknown => node.children ? [node.label, node.children.map(labels)] : node.label;

test("builds contest › level › year › round with quizzes, sources and levels only the sources have", () => {
  const levels = [{ topicId: "itmc-main-grade-2", title: "Grade 2", order: 1 }, { topicId: "itmc-main-grade-4", title: "Grade 4", order: 2 }];
  const quizzes: CoverageQuiz[] = [
    { topicId: "itmc-main-grade-2", quizId: "g2-2020", title: "Grade 2 2020" },
    { topicId: "itmc-main-grade-4", quizId: "g4-2019", title: "Grade 4 2019" },
    { topicId: "itmc-main-grade-4", quizId: "g4-2019-pre", title: "Grade 4 2019 Pre NE" },
  ];
  const files = [file("Grade-2_ITMC2019.pdf", { sha256: "a" }), file("Grade-3_ITMC2019.pdf")];
  const base = buildContestCoverage(levels, quizzes, null, sourcePaperSlots("ITMC", levels, files));
  const coverage = { ...base, sources: matchSourceCandidates("ITMC", base, files) };
  const tree = contestStructure("ITMC", coverage, names);
  assert.deepEqual(labels(tree), ["ITMC", [
    ["grade-2", ["2020", "2019"]],
    ["grade-3", ["2019"]],
    // Grade 4 runs to the contest's latest year, so 2020 is expected too.
    ["grade-4", ["2020", ["2019", ["Main", "Pre-NE"]]]],
  ]]);
  const grade2 = tree.children![0];
  assert.equal(grade2.children![1].cell?.status, "missing");
  assert.equal(grade2.children![1].counts.sources, 1);
  assert.equal(grade2.children![1].candidates?.[0]?.match, "exact");
  assert.deepEqual([tree.counts.have, tree.counts.missing, tree.counts.noTopic, tree.counts.quizzes], [3, 2, 1, 3]);
  // Only what needs work: the missing papers and the Grade 3 paper with no topic.
  assert.deepEqual(labels(problemsOnly(tree)!), ["ITMC", [["grade-2", ["2019"]], ["grade-3", ["2019"]], ["grade-4", ["2020"]]]]);
});

test("orders Kangaroo levels youngest first", () => {
  const levels = ["junior", "ecolier", "pre-ecolier", "benjamin"].map((slug, order) => ({ topicId: `ikmc-main-${slug}`, title: slug, order }));
  const coverage = buildContestCoverage(levels, levels.map(level => ({ topicId: level.topicId, quizId: `${level.topicId}-2020`, title: `${level.title} 2020` })), null);
  const tree = contestStructure("IKMC", coverage, { ...names, levelTitle: id => id.replace("ikmc-main-", "") });
  assert.deepEqual(tree.children!.map(node => node.label), ["pre-ecolier", "ecolier", "benjamin", "junior"]);
});
