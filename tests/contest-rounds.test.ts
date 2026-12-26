import assert from "node:assert/strict";
import test from "node:test";
import { includedRound, normalizeRound, readRound, sortRounds, standardRoundName } from "../src/features/topics/domain/contest-rounds.js";
import { sourceFileFacts, type SourceCandidateFile } from "../src/features/topics/domain/contest-source-candidates.js";

const file = (contest: string, name: string, extra: Partial<SourceCandidateFile> = {}): SourceCandidateFile =>
  ({ siteId: "s", siteName: "s", url: `https://x/${name}`, path: `s/${name}`, folder: "s", contest, ...extra });

test("a contest's round has one key under any of its names", () => {
  assert.equal(normalizeRound("SEAMO", "Global Round"), "SEAMO X");
  assert.equal(normalizeRound("seamo", "Vòng Quốc gia"), "");
  assert.equal(normalizeRound("SASMO", "Round 1"), "");
  assert.equal(normalizeRound("TIMO", "National Round"), "Heat");
  assert.equal(normalizeRound("IMAS", "Second Round"), "Round 2");
  // A round the contest does not list, and a contest with no list, keep their name.
  assert.equal(normalizeRound("SEAMO", "Final"), "Final");
  assert.equal(normalizeRound("OTHER", "Global Round"), "Global Round");
});

test("reads the short round names in Fermat contests' files", () => {
  assert.equal(readRound("HKIMO", "HKIMO_Grade_2_VL_2025.pdf"), "Pre-NE");
  assert.equal(readRound("FMO", "FMO_-_LOP1_-_CKQG_2023.pdf"), "Heat");
  assert.equal(readRound("HKIMO", "Đề thi Vòng quốc gia năm học 2017 – 2018"), "Heat");
  assert.equal(readRound("TIMO", "TIMO1_QT_22_23.pdf"), "Final");
  assert.equal(readRound("TIMO", "HEAT ROUND / VÒNG CHUNG KẾT QUỐC GIA"), "Heat");
  assert.equal(readRound("IMAS", "2011_IMAS_Round_2UPPro.pdf"), "Round 2");
  assert.equal(readRound("TIMO", "MATHX_TIMO_LOP_2_DE_THI_VONG_2_NAM_2024_DE.pdf"), "Heat");
  assert.equal(readRound("TIMO", "Đề thi vòng loại vòng 2"), "Pre-NE");
  assert.equal(readRound("HKIMO", "HKIMO_VONG_2.pdf"), "Round 2");
  assert.equal(normalizeRound("TIMO", "Round 2"), "Heat");
});

test("rounds follow the contest's order and have its names", () => {
  assert.deepEqual(sortRounds("TIMO", ["Final", "", "Heat", "Pre-NE"]), ["Pre-NE", "Heat", "Final", ""]);
  assert.deepEqual(sortRounds("OTHER", ["Final", "", "Heat"]), ["", "Final", "Heat"]);
  assert.equal(standardRoundName("SEAMO", "SEAMO X", "vi"), "Vòng quốc tế");
  assert.equal(standardRoundName("IKMC", "", "en"), undefined);
});

test("a source file's round set by hand under another name is the standard one", () => {
  assert.equal(sourceFileFacts(file("SEAMO", "a.pdf", { manual: { round: "Global Round" } })).round, "SEAMO X");
  assert.equal(sourceFileFacts(file("SEAMO", "a.pdf", { manual: { round: "National Round" } })).round, undefined);
});

test("ITMC's Pre-NE papers are in the national round and still say Pre-NE", () => {
  const facts = sourceFileFacts(file("ITMC", "Grade-6_ITMC2019_Pre-NE.pdf"));
  assert.equal(facts.round, undefined);
  assert.equal(facts.paperRound, "Pre-NE");
  assert.equal(includedRound("TIMO", "Pre-NE"), undefined);
});
