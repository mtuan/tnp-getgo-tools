import type { DynamicQuestionAiJobInput, DynamicQuestionFixResult } from "../../../shared/domain/models.js";

export const fixedNumericOptionsModel = "getgo-fixed-numeric-options";

export function fixedNumericOptions(input: DynamicQuestionAiJobInput): DynamicQuestionFixResult | undefined {
  if (input.operation !== "fix" || input.instructions.trim() !== "/dynamic-options") return;
  const code = input.question.advancedDynamic;
  const paramsSource = code?.paramsGeneratorTs?.replace(/^\s*\/\/[^\n]*\n/, "").trim();
  if (!code || !/^\(\)\s*=>\s*(?:\{\s*return\s*\{\s*\}\s*;?\s*\}|\(\s*\{\s*\}\s*\))$/.test(paramsSource ?? "")
    || !/^\s*\{\s*\}\s*$/.test(code.originParamsTs)) return;

  const answer = input.question.answer as {
    correct?: unknown;
    choices?: Record<string, unknown>;
    otherChoiceKey?: string;
  } | undefined;
  const choices = answer?.choices;
  const key = answer?.correct;
  if (!choices || typeof key !== "string" || key === answer.otherChoiceKey) return;
  const entries = Object.entries(choices);
  const regular = entries.filter(([label]) => label !== answer.otherChoiceKey).map(([, value]) => value);
  const correct = choices[key];
  if (regular.length < 2 || typeof correct !== "string"
    || !regular.every(value => typeof value === "string" && /^-?\d+$/.test(value) && Number.isSafeInteger(Number(value)))) return;
  const other = answer.otherChoiceKey ? choices[answer.otherChoiceKey] : undefined;
  if (answer.otherChoiceKey && (typeof other !== "string" || entries.at(-1)?.[0] !== answer.otherChoiceKey)) return;

  const radius = Math.max(10, regular.length * 3);
  const known = new Set(regular.map(Number));
  const candidates = Array.from({ length: 2 * radius + 1 }, (_, index) => Number(correct) + index - radius)
    .filter(value => Number.isSafeInteger(value) && !known.has(value) && (Number(correct) < 0 || value >= 0))
    .map(String);
  if (candidates.length < regular.length - 1) return;
  const source = code.questionGeneratorTs.trim().replace(/;$/, "");
  const explanation = input.context.locale === "vi"
    ? "Giữ đáp án đúng và tạo các phương án nhiễu mới. Bản xem trước gốc giữ các phương án tĩnh."
    : "Kept the correct answer and generated new distractors. The original preview keeps the static choices.";
  return {
    model: fixedNumericOptionsModel,
    changes: [{
      field: "paramsGeneratorTs",
      source: "() => ({ randomizeAnswerChoices: true as boolean })",
      reason: "Distinguish generated options from the original preview without changing the question parameters.",
    }, {
      field: "questionGeneratorTs",
      source: `({ randomizeAnswerChoices }: { randomizeAnswerChoices?: boolean }) => {
  const question = (${source})({})
  if (!randomizeAnswerChoices) {
    return { ...question, answer: { ...question.answer, choices: ${JSON.stringify(choices)}, correct: ${JSON.stringify(key)} } }
  }
  const correct = ${JSON.stringify(correct)}
  const distractors = QB.rnd.pick(${JSON.stringify(candidates)}, ${regular.length - 1})
  const answer = QB.answer.choice(correct, [correct, ...distractors]${other === undefined ? "" : `, { otherChoice: ${JSON.stringify(other)} }`})
  return { ...question, answer: { ...question.answer, ...answer } }
}`,
      reason: "Generate distinct distractors around the fixed correct answer and preserve the original choices for review.",
    }],
    summary: { parameterizedValues: [], explanation, assumptions: [], warnings: [], confidence: 1 },
    explanation,
    warnings: [],
    request: { administratorInstructions: input.instructions },
    usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0 },
  };
}
