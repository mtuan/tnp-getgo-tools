import type { DynamicQuestionAiJobInput, StaticQuestionAnswerResult } from "../../../shared/domain/models.js";

export function setStaticAnswer(input: DynamicQuestionAiJobInput): StaticQuestionAnswerResult {
  const vietnamese = input.context.locale === "vi";
  const letters = /^\/set-answer\s+([a-z](?:[\s,;]+[a-z])*)$/i.exec(input.instructions.trim())?.[1]?.toUpperCase().split(/[\s,;]+/);
  if (!letters) throw new Error(vietnamese ? "Nhập chữ cái của phương án, ví dụ /set-answer C hoặc /set-answer C, D." : "Enter a choice letter, for example /set-answer C or /set-answer C, D.");
  const answer = input.question.answer as { choices?: Record<string, unknown> } | undefined;
  const unknown = letters.find(letter => !answer?.choices || !Object.hasOwn(answer.choices, letter));
  if (unknown)
    throw new Error(vietnamese ? `Câu hỏi không có phương án ${unknown}.` : `This question has no choice ${unknown}.`);
  const choice = [...new Set(letters)].join(", ");
  return {
    answerOnly: true,
    correctChoice: choice,
    correctValue: "",
    explanation: { en: "", vi: "" },
    model: "getgo-set-static-answer",
    aiResponse: vietnamese ? `Đã đặt phương án ${choice} là đáp án đúng.` : `Marked choice ${choice} as correct.`,
  };
}
