import type { DynamicQuestionAiJobInput, StaticQuestionAnswerResult } from "../../../shared/domain/models.js";

export function setStaticAnswer(input: DynamicQuestionAiJobInput): StaticQuestionAnswerResult {
  const vietnamese = input.context.locale === "vi";
  const choice = /^\/set-answer\s+([a-z])$/i.exec(input.instructions.trim())?.[1]?.toUpperCase();
  if (!choice) throw new Error(vietnamese ? "Nhập chữ cái của phương án, ví dụ /set-answer C." : "Enter a choice letter, for example /set-answer C.");
  const answer = input.question.answer as { choices?: Record<string, unknown> } | undefined;
  if (!answer?.choices || !Object.hasOwn(answer.choices, choice))
    throw new Error(vietnamese ? `Câu hỏi không có phương án ${choice}.` : `This question has no choice ${choice}.`);
  return {
    answerOnly: true,
    correctChoice: choice,
    correctValue: "",
    explanation: { en: "", vi: "" },
    model: "getgo-set-static-answer",
    aiResponse: vietnamese ? `Đã đặt phương án ${choice} là đáp án đúng.` : `Marked choice ${choice} as correct.`,
  };
}
