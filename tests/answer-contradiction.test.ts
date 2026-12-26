import assert from "node:assert/strict";
import test from "node:test";
import { answerContradiction } from "../src/features/ai/domain/answer-contradiction.js";

const find = (choices: Record<string, unknown> | undefined, picked: string, en: string, vi = "") =>
  answerContradiction({ type: choices ? "text_choice" : "input", ...(choices ? { choices } : {}), correct: "saved" },
    { correctChoice: choices ? picked : "", correctValue: choices ? "" : picked, explanation: { en, vi } });

// Real results of answer checks.
test("an explanation that ends on another answer than the picked one is found", () => {
  const cases: Array<[Record<string, unknown>, string, string]> = [
    [{ A: "60 times", D: "100 times", E: "105 times" }, "D", "- The total is 70 + 35 = 105.\n\nThe answer is 105 times."],
    [{ A: "7", D: "16", E: "20" }, "D", "- 11 + 9 = 20.\n\nThe answer is 20."],
    [{ A: "17 cm", B: "17.5 cm", E: "19 cm" }, "B", "- 28 − 9 = 19 cm.\n\nThe answer is 19 cm."],
    [{ B: "3 or 4", C: "only 4", D: "4 or 5" }, "D", "- So 5 girls are impossible.\n\nThe answer is 4."],
    [{ A: 1, B: 2, C: 3 }, "A", "- Tim will turn 9 in 3 years.\n\nThe answer is 3."],
    [{ A: "−18", B: "−12", C: "−8" }, "C", "- The smaller sum is −12.\n\nThe answer is −12."],
    [{ B: "45", C: "135", E: "150" }, "E", "The answer is 135°."],
    [{ B: "$4\\pi$", C: "$6\\pi$" }, "B", "The answer is C ($6\\pi$ cm)."],
    [{ A: "286713", E: "None of the above" }, "A", "The answer is None of the above."],
    [{ A: "1:4", D: "3: 4" }, "D", "The ratio is 12:4 = 3:1. The answer is 3:1."],
    [{ C: "3", E: "7" }, "E", "There are 10 − 7 = 3 boys. The answer is E (3)."],
    [{ C: "3", E: "7" }, "E", "- Check: 3 + 7 = 10.\n\nThe answer is 3 (E)."],
    [{ C: "3", E: "7" }, "E", "- 7 + 3 = 10.\n\nThe answer is 3 (C)."],
    [{ C: "asset:c.png", E: "asset:e.png" }, "C", "The answer is picture E."],
    [{ C: "asset:c.png", E: "asset:e.png" }, "C", "C matches the central crossing. The answer is E."],
  ];
  for (const [choices, picked, text] of cases) assert.ok(find(choices, picked, text), text);
  assert.deepEqual(find({ D: "100 times", E: "105 times" }, "D", "The answer is 105 times."), { stated: "105 times", picked: "D (100 times)" });
  assert.ok(find({ A: "5", B: "6" }, "A", "The answer is 5.", "Đáp án là 6."), "one language is enough");
  assert.ok(find(undefined, "18", "The answer is 12."));
  assert.ok(find(undefined, "3/4", "The answer is $\\frac23$."));
  assert.ok(find(undefined, "24:13", "The answer is 16:9."));
});

test("anything that can mean the picked answer, or has no clear conclusion, is not a contradiction", () => {
  const cases: Array<[Record<string, unknown> | undefined, string, string]> = [
    [{ A: "$S/2$", B: "$S/6$", D: "$\\frac{1}{12} S$" }, "D", "The answer is $\\frac{S}{12}$."],
    [{ A: "5", E: ": 6" }, "E", "The answer is 6."],
    [{ B: "14", D: "30" }, "D", "- Check: 30 + 16 − 32 = 14.\n\nThe answer is 30 (D)."],
    [{ B: "24", D: "30 cabins" }, "D", "The answer is $30$ (D)."],
    [{ C: "asset:c.png", E: "asset:e.png" }, "E", "The answer is picture E."],
    [undefined, "30", "- Check: 30 + 16 − 32 = 14.\n\nThe answer is 30."],
    [{ A: "–2006", B: "2006" }, "A", "The answer is −2006."],
    [{ A: "6⁴", B: "5⁴" }, "A", "The answer is 1296."],
    [{ A: "1/2", B: "2" }, "A", "The answer is 0.5."],
    [{ A: "21", B: "12" }, "A", "The answer is 21 minutes."],
    [{ A: "1,000", B: "100" }, "A", "The answer is 1000."],
    [{ A: "B", B: "A" }, "A", "The answer is B."],
    [{ A: "asset:a.png", B: "asset:b.png" }, "A", "The answer is 3."],
    [{ A: "5", B: "10" }, "A", "- The two numbers add up to 10."],
    [{ A: "5", B: "10" }, "A", "The answer is 10 at first.\n\nSo half of it is 5."],
    [{ A: "120 cm", B: "2 m" }, "A", "The answer is 1.2 m."],
    [undefined, "$\\frac{x}{x-1}$", "The answer is $x/(x-1)$."],
    [undefined, "21", "The answer is 21 cm."],
    [undefined, "2, 3", "The answer is 3."],
    [undefined, "10:30", "The answer is 10."],
    [undefined, "9:05", "The answer is 21:05."],
    [undefined, "3:4", "The answer is 6 : 8."],
    [undefined, "3:4", "The answer is 4:3."],
  ];
  for (const [choices, picked, text] of cases) assert.equal(find(choices, picked, text), undefined, text);
});
