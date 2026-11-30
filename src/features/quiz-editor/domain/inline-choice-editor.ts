import type { ContestQuizQuestionRecord } from "../../../shared/domain/models.js";

function answerOf(record: ContestQuizQuestionRecord): Record<string, unknown> {
  return record.answer && typeof record.answer === "object" && !Array.isArray(record.answer)
    ? record.answer as Record<string, unknown>
    : { type: "input", correct: "" };
}

function nextChoiceLabel(labels: string[]): string {
  const alphabetic = labels
    .filter((label) => /^[A-Z]$/.test(label))
    .map((label) => label.charCodeAt(0) - 64);
  const nextAlphabetic = Math.max(0, ...alphabetic) + 1;
  if (nextAlphabetic <= 26) return String.fromCharCode(64 + nextAlphabetic);
  let index = labels.length + 1;
  while (labels.includes(`Option ${index}`)) index += 1;
  return `Option ${index}`;
}

export function withTrailingEmptyInlineChoice(
  record: ContestQuizQuestionRecord,
): ContestQuizQuestionRecord {
  const answer = answerOf(record);
  const hasChoiceMap = Boolean(answer.choices && typeof answer.choices === "object" && !Array.isArray(answer.choices));
  if (!hasChoiceMap && !(typeof answer.type === "string" && answer.type.includes("choice")))
    return record;
  const choices = hasChoiceMap
    ? answer.choices as Record<string, unknown>
    : {};
  const labels = Object.keys(choices);
  const lastValue = labels.length ? choices[labels.at(-1)!] : undefined;
  if (typeof lastValue === "string" && lastValue.trim() === "") return record;
  return {
    ...record,
    answer: {
      ...answer,
      choices: { ...choices, [nextChoiceLabel(labels)]: "" },
    },
  };
}
