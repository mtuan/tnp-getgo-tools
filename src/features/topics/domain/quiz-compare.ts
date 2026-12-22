/**
 * Two versions of a contest paper, question by question: which questions are the same one (by their words, so a
 * different order or numbering still pairs them), and whether a pair differs in its words or its answer.
 */

/** A question as compared: its words (English, else Vietnamese) and its correct answer's value. */
export interface ComparedQuestion { text: string; answer: string }

/** same: words and answer agree; text: the words differ; answer: the answer differs; left/right: on one side only. */
export type PairState = "same" | "text" | "answer" | "left" | "right";

export interface QuestionPair { left?: number; right?: number; state: PairState; similarity: number }

/** Words only: no pictures' paths, accents, case or punctuation. */
export function comparableWords(text: string): string[] {
  return text.replace(/!\[[^\]]*\]\([^)]*\)/g, " picture ").replace(/asset:\S+/g, " picture ")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase()
    .split(/[^a-z0-9]+/).filter(Boolean);
}

/** How alike two questions' words are, 0 to 1 (shared words over all words, each counted as often as it appears). */
export function wordSimilarity(a: string, b: string): number {
  const left = comparableWords(a);
  const right = comparableWords(b);
  if (!left.length && !right.length) return 1;
  const counts = new Map<string, number>();
  for (const word of left) counts.set(word, (counts.get(word) ?? 0) + 1);
  let shared = 0;
  for (const word of right) {
    const count = counts.get(word) ?? 0;
    if (count > 0) { shared += 1; counts.set(word, count - 1); }
  }
  return (2 * shared) / (left.length + right.length);
}

const sameAnswer = (a: string, b: string) => comparableWords(a).join(" ") === comparableWords(b).join(" ");

/**
 * Pairs the questions, most alike first (at least `threshold` alike; a question at the same place counts a little
 * more, so short twins keep their order). Rows follow the left quiz's order; a right question with no pair comes
 * after the row of the question before it.
 */
export function pairQuestions(left: ComparedQuestion[], right: ComparedQuestion[], threshold = 0.5): QuestionPair[] {
  const scores: { left: number; right: number; similarity: number; score: number }[] = [];
  left.forEach((a, i) => right.forEach((b, j) => {
    const similarity = wordSimilarity(a.text, b.text);
    if (similarity >= threshold) scores.push({ left: i, right: j, similarity, score: similarity + (i === j ? 0.05 : 0) });
  }));
  scores.sort((a, b) => b.score - a.score || Math.abs(a.left - a.right) - Math.abs(b.left - b.right));
  const rightOf = new Map<number, { right: number; similarity: number }>();
  const usedRight = new Set<number>();
  for (const score of scores) {
    if (rightOf.has(score.left) || usedRight.has(score.right)) continue;
    rightOf.set(score.left, score);
    usedRight.add(score.right);
  }
  const rows: QuestionPair[] = [];
  const placeRight = (upTo: number) => {
    for (let j = 0; j <= upTo; j += 1) if (!usedRight.has(j)) { usedRight.add(j); rows.push({ right: j, state: "right", similarity: 0 }); }
  };
  left.forEach((question, i) => {
    const pair = rightOf.get(i);
    if (!pair) { rows.push({ left: i, state: "left", similarity: 0 }); return; }
    placeRight(pair.right - 1);
    const state: PairState = !sameAnswer(question.answer, right[pair.right].answer) ? "answer" : pair.similarity < 0.9 ? "text" : "same";
    rows.push({ left: i, right: pair.right, state, similarity: pair.similarity });
  });
  placeRight(right.length - 1);
  return rows;
}

/** How many rows are in each state. */
export function pairTotals(rows: QuestionPair[]): Record<PairState, number> {
  const totals: Record<PairState, number> = { same: 0, text: 0, answer: 0, left: 0, right: 0 };
  for (const row of rows) totals[row.state] += 1;
  return totals;
}
