import type { ContestQuizQuestionRecord, StaticQuestionAnswerResult } from "../../../shared/domain/models.js";

export function applyAiAnswer(record: ContestQuizQuestionRecord, result: StaticQuestionAnswerResult): ContestQuizQuestionRecord {
  const answer = record.answer && typeof record.answer === "object" && !Array.isArray(record.answer)
    ? record.answer as Record<string, unknown>
    : null;
  if (!answer) throw new Error("This question does not have an editable answer field.");
  const choices = answer.choices && typeof answer.choices === "object" && !Array.isArray(answer.choices)
    ? answer.choices as Record<string, unknown>
    : null;
  let correct: unknown;
  if (choices) {
    if (!result.correctChoice || !Object.hasOwn(choices, result.correctChoice))
      throw new Error(`AI returned choice “${result.correctChoice || result.correctValue}”, which is not one of the existing choices.`);
    correct = result.correctChoice;
  } else {
    const current = answer.correct;
    const numeric = typeof current === "number" || (result.revision && answer.inputType === "number" && Number.isFinite(Number(result.correctValue)));
    correct = numeric && result.correctValue.trim() !== ""
      ? Number(result.correctValue)
      : result.correctValue;
    if (numeric && !Number.isFinite(correct))
      throw new Error(`AI returned “${result.correctValue}”, which is not a valid number.`);
  }
  const currentExplanation = record.explanation && typeof record.explanation === "object" && !Array.isArray(record.explanation)
    ? record.explanation as Record<string, unknown>
    : {};
  const revision = result.revision;
  const updatedChoices = choices && revision ? { ...choices } : undefined;
  for (const choice of revision?.choices ?? []) {
    const original = updatedChoices && Object.hasOwn(updatedChoices, choice.key) ? updatedChoices[choice.key] : undefined;
    const value = choice.value.trim();
    const imageReference = /^(asset:|data:image\/)/i;
    if (!updatedChoices || !value || imageReference.test(value))
      throw new Error(`AI returned an invalid edit for choice “${choice.key}”.`);
    if (typeof original === "string" && !imageReference.test(original)) {
      updatedChoices[choice.key] = value;
    } else if (typeof original === "number" && Number.isFinite(Number(value))) {
      updatedChoices[choice.key] = Number(value);
    } else {
      throw new Error(`AI returned an invalid edit for choice “${choice.key}”.`);
    }
  }
  const revisedAnswer = { ...answer, ...(updatedChoices ? { choices: updatedChoices } : {}), correct };
  if (revision && !choices) {
    if (revision.unit.trim()) Object.assign(revisedAnswer, { unit: revision.unit.trim() });
    else Reflect.deleteProperty(revisedAnswer, "unit");
  }
  return {
    ...record,
    ...(revision ? { text_en: revision.textEn.trim(), text_vn: revision.textVi.trim() } : {}),
    answer: revisedAnswer,
    explanation: { ...currentExplanation, en: result.explanation.en, vi: result.explanation.vi },
  };
}
